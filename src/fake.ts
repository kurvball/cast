import { CastError } from './errors.ts';
import { hashOf, isObject, type JsonObject, type JsonValue } from './json.ts';
import type { Role } from './role.ts';
import { renderFake } from './targets/fake.ts';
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
  readonly outcome: 'answered' | 'failed';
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
  readonly record: RunRecord;
}

const DEFAULT_START = '2026-01-01T00:00:00.000Z';

export function readScript(value: unknown): FakeScript {
  if (!isObject(value) || value.v !== 1 || !Array.isArray(value.steps)) {
    throw new CastError(
      'script',
      'A fake script is {"v": 1, "steps": [...]}: each step a call, an answer or a failure.',
    );
  }
  value.steps.forEach((step, i) => {
    const kinds = isObject(step) ? ['call', 'answer', 'fail'].filter((key) => key in step) : [];
    if (kinds.length !== 1)
      throw new CastError(
        'script',
        `Step ${i + 1} must be one of {"call", "input"}, {"answer"} or {"fail", "says"}.`,
      );
    if (isObject(step) && 'call' in step && (typeof step.call !== 'string' || !('input' in step))) {
      throw new CastError('script', `Step ${i + 1} calls a tool: give its name as "call" and its "input".`);
    }
  });
  return value as unknown as FakeScript;
}

const fail = (code: string, says: string): Failure => ({ code: code as Failure['code'], says });

export function play<I>(role: Role<I>, input: I, script: FakeScript): Play {
  const rendering = renderFake(role, input);
  const any = role as Role<unknown>;
  const contract = role.contract;
  const steps: PlayedStep[] = [];
  const toolCalls: { name: string; inputHash: string }[] = [];
  let outcome: 'answered' | 'failed' | null = null;
  let codes: string[] = [];
  const stop = (step: PlayedStep, result: 'answered' | 'failed') => {
    steps.push(step);
    outcome = result;
    codes = step.failures.map((failure) => failure.code);
  };
  for (const [i, step] of script.steps.entries()) {
    const at = i + 1;
    if (outcome !== null) {
      stop(
        {
          step: at,
          kind: 'fail',
          ok: false,
          failures: [fail('after_end', 'A step comes after the run ended.')],
        },
        'failed',
      );
      break;
    }
    if ('fail' in step) {
      stop(
        {
          step: at,
          kind: 'fail',
          ok: false,
          failures: [fail(step.fail, step.says ?? 'The script fails here.')],
        },
        'failed',
      );
      continue;
    }
    if ('answer' in step) {
      const validation = validate(role, step.answer);
      const failures =
        'endsWith' in contract
          ? [
              fail(
                'wrong_tool',
                `The contract ends with the tool "${contract.endsWith}", not a final answer.`,
              ),
            ]
          : validation.failures;
      stop(
        { step: at, kind: 'answer', ok: failures.length === 0, failures },
        failures.length === 0 ? 'answered' : 'failed',
      );
      continue;
    }
    const declared = role.tools.find((candidate) => candidate.name === step.call);
    toolCalls.push({ name: step.call, inputHash: hashOf(step.input) });
    if (!declared) {
      stop(
        {
          step: at,
          kind: 'call',
          name: step.call,
          ok: false,
          failures: [fail('unknown_tool', `The role doesn't declare the tool "${step.call}".`)],
        },
        'failed',
      );
      continue;
    }
    const failures = schemaFailures(declared.inputSchema as JsonObject, step.input);
    if (failures.length > 0) {
      stop({ step: at, kind: 'call', name: step.call, ok: false, failures }, 'failed');
      continue;
    }
    steps.push({ step: at, kind: 'call', name: step.call, ok: true, failures: [] });
    if ('endsWith' in contract && contract.endsWith === step.call) outcome = 'answered';
  }
  if (outcome === null) {
    outcome = 'failed';
    codes = ['no_answer'];
    steps.push({
      step: script.steps.length + 1,
      kind: 'fail',
      ok: false,
      failures: [fail('no_answer', 'The script ended before the contract was met.')],
    });
  }
  const start = new Date(script.start ?? DEFAULT_START);
  if (Number.isNaN(start.getTime()))
    throw new CastError('script', `The script's start, "${script.start}", isn't a date and time.`);
  const ended = new Date(start.getTime() + (script.stepMs ?? 1000) * script.steps.length);
  const record: RunRecord = {
    v: 1,
    role: roleRef(any),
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
  return { v: 1, ok: outcome === 'answered', steps, record };
}
