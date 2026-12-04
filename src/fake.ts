import { CastError } from './errors.ts';
import { hashOf, type JsonObject, type JsonValue } from './json.ts';
import type { Role } from './role.ts';
import { schemaValidator } from './schema.ts';
import { renderFake, type FakeOptions } from './targets/fake.ts';
import { roleRef, type RoleRef } from './targets/common.ts';
import { schemaFailures, validate, type Failure } from './validate.ts';

export type FakeStep =
  | { readonly call: string; readonly input: JsonValue }
  | { readonly answer: JsonValue }
  | { readonly fail: string; readonly says?: string };

export interface FakeScript {
  readonly v: 1;
  readonly role?: string;
  readonly start?: string;
  readonly stepMs?: number;
  readonly usage?: { readonly inputTokens?: number; readonly outputTokens?: number };
  readonly steps: readonly FakeStep[];
}

export interface RunRecord {
  readonly v: 1;
  readonly role: RoleRef;
  readonly rendering: string;
  readonly engine: string;
  readonly model: string | null;
  readonly effort: string | null;
  readonly started: string;
  readonly ended: string;
  readonly usage: { readonly inputTokens: number; readonly outputTokens: number };
  readonly toolCalls: readonly { readonly name: string; readonly inputHash: string }[];
  readonly outcome: 'answered' | 'failed' | 'cancelled';
  readonly failures: readonly string[];
}

export interface PlayedStep {
  readonly step: number;
  readonly kind: 'call' | 'answer' | 'fail';
  readonly name?: string;
  readonly ok: boolean;
  readonly failures: readonly Failure[];
}

export interface Play {
  readonly v: 1;
  readonly ok: boolean;
  readonly steps: readonly PlayedStep[];
  readonly end: {
    readonly code: 'answered' | 'failed' | 'cancelled' | 'no_answer' | 'after_end';
    readonly says: string;
  };
  readonly unplayed: number;
  readonly record: RunRecord;
}

const DEFAULT_START = '2026-01-01T00:00:00.000Z';

export function readScript(value: unknown): FakeScript {
  const valid = schemaValidator('fake-script');
  if (!valid(value)) {
    const said = (valid.errors ?? [])
      .slice(0, 3)
      .map((error) => `${error.instancePath || 'the script'} ${error.message ?? ''}`)
      .join('; ');
    throw new CastError(
      'script',
      `This isn't a fake script ({"v": 1, "steps": [{"call", "input"} | {"answer"} | {"fail", "says"}]}): ${said}.`,
    );
  }
  const script = value as FakeScript;
  if (script.start !== undefined && Number.isNaN(new Date(script.start).getTime())) {
    throw new CastError('script', `The script's start, "${script.start}", isn't a date and time.`);
  }
  return script;
}

const fail = (code: string, says: string): Failure => ({ code, says });

export function play<I>(role: Role<I>, input: I, script: FakeScript, options: FakeOptions = {}): Play {
  if (script.role !== undefined && script.role !== role.id) {
    throw new CastError('script', `The script is for the role "${script.role}", not "${role.id}".`);
  }
  const rendering = renderFake(role, input, options);
  const contract = role.contract;
  const steps: PlayedStep[] = [];
  const toolCalls: { name: string; inputHash: string }[] = [];
  let outcome: 'answered' | 'failed' | 'cancelled' | null = null;
  let codes: string[] = [];
  const finish = (step: PlayedStep) => {
    steps.push(step);
    outcome = step.ok
      ? 'answered'
      : step.kind === 'fail' && step.failures[0]?.code === 'cancelled'
        ? 'cancelled'
        : 'failed';
    codes = step.failures.map((failure) => failure.code);
  };
  let played = 0;
  for (const [i, step] of script.steps.entries()) {
    if (outcome !== null) break;
    played += 1;
    const at = i + 1;
    if ('fail' in step) {
      finish({
        step: at,
        kind: 'fail',
        ok: false,
        failures: [fail(step.fail, step.says ?? 'The script fails here.')],
      });
      continue;
    }
    if ('answer' in step) {
      const failures =
        'endsWith' in contract
          ? [
              fail(
                'wrong_tool',
                `The contract ends with the tool "${contract.endsWith}", not a final answer.`,
              ),
            ]
          : validate(role, step.answer).failures;
      finish({ step: at, kind: 'answer', ok: failures.length === 0, failures });
      continue;
    }
    toolCalls.push({ name: step.call, inputHash: hashOf(step.input) });
    const declared = role.tools.find((candidate) => candidate.name === step.call);
    if (!declared) {
      finish({
        step: at,
        kind: 'call',
        name: step.call,
        ok: false,
        failures: [fail('unknown_tool', `The role doesn't declare the tool "${step.call}".`)],
      });
      continue;
    }
    const failures = schemaFailures(
      declared.inputSchema as JsonObject,
      step.input,
      `Role ${role.id}'s tool ${declared.name}`,
    );
    if (failures.length > 0) {
      finish({ step: at, kind: 'call', name: step.call, ok: false, failures });
      continue;
    }
    steps.push({ step: at, kind: 'call', name: step.call, ok: true, failures: [] });
    if ('endsWith' in contract && contract.endsWith === step.call) outcome = 'answered';
  }
  const unplayed = script.steps.length - played;
  let end: Play['end'];
  if (outcome === 'answered' && unplayed > 0) {
    outcome = 'failed';
    codes = ['after_end'];
    end = {
      code: 'after_end',
      says: `The run ended at step ${played}, and ${unplayed} more ${unplayed === 1 ? 'step comes' : 'steps come'} after it.`,
    };
  } else if (outcome === null && 'none' in contract) {
    outcome = 'answered';
    end = { code: 'answered', says: 'The script ended, and the role has no contract to meet.' };
  } else if (outcome === null) {
    outcome = 'failed';
    codes = ['no_answer'];
    end = { code: 'no_answer', says: 'The script ended before the contract was met.' };
  } else if ((outcome as string | null) === 'cancelled') {
    end = { code: 'cancelled', says: `The script cancelled the run at step ${played}.` };
  } else {
    end =
      outcome === 'answered'
        ? { code: 'answered', says: 'The contract was met.' }
        : { code: 'failed', says: `Step ${played} failed.` };
  }
  const start = new Date(script.start ?? DEFAULT_START);
  const ended = new Date(start.getTime() + (script.stepMs ?? 1000) * played);
  const record: RunRecord = {
    v: 1,
    role: roleRef(role as Role<unknown>),
    rendering: rendering.hash,
    engine: 'fake',
    model: rendering.model,
    effort: rendering.effort,
    started: start.toISOString(),
    ended: ended.toISOString(),
    usage: { inputTokens: script.usage?.inputTokens ?? 0, outputTokens: script.usage?.outputTokens ?? 0 },
    toolCalls,
    outcome,
    failures: codes,
  };
  return { v: 1, ok: outcome === 'answered', steps, end, unplayed, record };
}
