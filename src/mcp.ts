import { execFile, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { TARGETS } from './render.ts';
import { VERSION } from './version.ts';

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

export const INSTRUCTIONS =
  'Cast keeps what an agent is told in a role, and renders it exactly for the engine that runs it. In a project with a cast.config.ts, list the roles, render one to read what its agent gets, check every role before you push, and play a fake script to test one without a model: the skill at skill/cast/SKILL.md in the package teaches the loop.';

type Kind = 'string' | 'boolean' | 'target';

interface Argument {
  readonly kind: Kind;
  readonly description: string;
}

interface Tool {
  readonly name: string;
  readonly description: string;
  readonly schema: string;
  readonly args: Readonly<Record<string, Argument>>;
  readonly required?: readonly string[];
  readonly readOnly: boolean;
  readonly positional?: readonly string[];
  readonly argv: (args: Readonly<Record<string, unknown>>) => string[];
}

const text = (args: Readonly<Record<string, unknown>>, name: string) => args[name] as string | undefined;
const optional = (flag: string, value: string | undefined) =>
  value === undefined ? [] : [`${flag}=${value}`];

export const TOOLS: readonly Tool[] = [
  {
    name: 'list',
    description:
      "Lists the project's roles, with each one's version, hash, file and lock state, its parts, tools and examples. Answers with list.schema.json.",
    schema: 'list',
    args: {},
    readOnly: true,
    argv: () => ['list'],
  },
  {
    name: 'render',
    description:
      'Renders a role for one engine, and sends nothing: the first message and arguments for claude-code, the prompt and query() options for agent-sdk, the request and body for messages, the text and tools for fake, the SKILL.md for skill. With turn, that later turn of the role: one that continues the conversation gives only its message, or its prompt for agent-sdk. Answers with render.schema.json.',
    schema: 'render',
    args: {
      role: { kind: 'string', description: "The role's id." },
      target: { kind: 'target', description: 'The engine to render for.' },
      turn: {
        kind: 'string',
        description:
          "The name of the role's later turn to render; example then names one of that turn's examples.",
      },
      input: {
        kind: 'string',
        description:
          'A JSON file with the role\'s input and the render options per target: {"v": 1, "input": …, "options": {…}}.',
      },
      example: { kind: 'string', description: "The name of the role's example whose input to take." },
    },
    required: ['role', 'target'],
    readOnly: true,
    positional: ['role'],
    argv: (args) => [
      'render',
      text(args, 'role')!,
      `--target=${text(args, 'target')!}`,
      ...optional('--turn', text(args, 'turn')),
      ...optional('--input', text(args, 'input')),
      ...optional('--example', text(args, 'example')),
    ],
  },
  {
    name: 'check',
    description:
      'Checks every role without calling a model: a tool an agent is told about and not granted, an example that renders nowhere, a hash that changed without a new version. Findings answer with ok false, not as an error. With lock, writes cast.lock.json when nothing fails. Answers with check.schema.json.',
    schema: 'check',
    args: { lock: { kind: 'boolean', description: 'Write cast.lock.json when nothing fails.' } },
    readOnly: false,
    argv: (args) => ['check', ...(args.lock === true ? ['--lock'] : [])],
  },
  {
    name: 'validate',
    description:
      'Checks one answer, or a final tool call {"tool", "input"}, kept in a JSON file, against the role\'s contract. An answer that fails answers with ok false, not as an error. Answers with validate.schema.json.',
    schema: 'validate',
    args: {
      role: { kind: 'string', description: "The role's id." },
      answer: { kind: 'string', description: 'The JSON file that holds the answer.' },
    },
    required: ['role', 'answer'],
    readOnly: true,
    positional: ['role', 'answer'],
    argv: (args) => ['validate', text(args, 'role')!, text(args, 'answer')!],
  },
  {
    name: 'play',
    description:
      'Plays a fake script against a role on the fake engine, with no model, and answers with each step and the run record. A run that fails answers with ok false, not as an error. Answers with play.schema.json.',
    schema: 'play',
    args: {
      role: { kind: 'string', description: "The role's id." },
      script: { kind: 'string', description: 'The fake script, a JSON file: {"v": 1, "steps": [...]}.' },
      input: { kind: 'string', description: "A JSON file with the role's input." },
      example: { kind: 'string', description: "The name of the role's example whose input to take." },
    },
    required: ['role', 'script'],
    readOnly: true,
    positional: ['role'],
    argv: (args) => [
      'play',
      text(args, 'role')!,
      `--script=${text(args, 'script')!}`,
      ...optional('--input', text(args, 'input')),
      ...optional('--example', text(args, 'example')),
    ],
  },
];

const SCHEMAS = new URL('../schema/v1/', import.meta.url);
const schemaFile = (name: string) =>
  JSON.parse(readFileSync(new URL(name, SCHEMAS), 'utf8')) as Record<string, unknown>;

const without = (object: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

const NOTES = new Set(['description', 'title', 'x-added-in', '$comment']);

function inline(value: unknown, from: Record<string, unknown>, seen: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map((item) => inline(item, from, seen));
  if (value === null || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  if (typeof object.$ref === 'string') {
    const [file = '', pointer = ''] = object.$ref.split('#');
    const source = file === '' ? from : schemaFile(file);
    const key = `${file === '' ? String(from.$id) : file}#${pointer}`;
    if (seen.includes(key))
      throw new Error(`The schema refers to itself at ${object.$ref}: inline it by hand.`);
    let target: unknown = source;
    for (const part of pointer.split('/').filter(Boolean))
      target = (target as Record<string, unknown>)[part.replaceAll('~1', '/').replaceAll('~0', '~')];
    if (target === null || typeof target !== 'object')
      throw new Error(`The schema's ${object.$ref} leads nowhere.`);
    const resolved = inline(without(target as Record<string, unknown>, ['$id', '$schema']), source, [
      ...seen,
      key,
    ]);
    const siblings = inline(without(object, ['$ref']), from, seen) as Record<string, unknown>;
    if (Object.keys(siblings).every((name) => NOTES.has(name)))
      return { ...(resolved as object), ...siblings };
    return { allOf: [resolved, siblings] };
  }
  return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, inline(item, from, seen)]));
}

export function outputSchemaOf(name: string): Record<string, unknown> {
  const schema = schemaFile(`${name}.schema.json`);
  const inlined = without(inline(schema, schema) as Record<string, unknown>, ['$defs']);
  if (JSON.stringify(inlined).includes('"$ref"'))
    throw new Error(`${name}.schema.json keeps a $ref once inlined.`);
  return inlined;
}

function inputSchemaOf(tool: Tool): Record<string, unknown> {
  const properties = Object.fromEntries(
    Object.entries(tool.args).map(([name, arg]) => [
      name,
      arg.kind === 'target'
        ? { enum: [...TARGETS], description: arg.description }
        : { type: arg.kind, description: arg.description },
    ]),
  );
  return {
    type: 'object',
    properties,
    ...(tool.required === undefined ? {} : { required: [...tool.required] }),
    additionalProperties: false,
  };
}

export function toolList(): Record<string, unknown>[] {
  return TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: inputSchemaOf(tool),
    outputSchema: outputSchemaOf(tool.schema),
    annotations: {
      readOnlyHint: tool.readOnly,
      ...(tool.readOnly ? {} : { destructiveHint: false }),
      idempotentHint: true,
      openWorldHint: false,
    },
  }));
}

const usage = (says: string) => ({
  content: [{ type: 'text', text: JSON.stringify({ v: 1, ok: false, error: { code: 'usage', says } }) }],
  isError: true,
});

function problemWith(tool: Tool, given: unknown): string | null {
  if (given !== undefined && given !== null && (typeof given !== 'object' || Array.isArray(given)))
    return `Give \`${tool.name}\` its arguments as an object.`;
  const args = (given ?? {}) as Record<string, unknown>;
  const takes = Object.keys(tool.args);
  for (const [name, value] of Object.entries(args)) {
    const arg = tool.args[name];
    if (typeof value === 'string' && value.includes('\u0000')) return `\`${name}\` holds a NUL character.`;
    if (typeof value === 'string' && tool.positional?.includes(name) && value.startsWith('-'))
      return `\`${name}\` can't start with "-".`;
    if (arg === undefined)
      return `\`${tool.name}\` takes no ${name}: it takes ${takes.length > 0 ? takes.join(', ') : 'none'}.`;
    if (arg.kind === 'target' && !(TARGETS as readonly string[]).includes(value as string))
      return `Give \`target\` one of ${TARGETS.join(', ')}.`;
    if (arg.kind !== 'target' && typeof value !== arg.kind)
      return `Give \`${name}\` ${arg.kind === 'string' ? 'a string' : 'true or false'}.`;
  }
  for (const name of tool.required ?? [])
    if (args[name] === undefined) return `\`${tool.name}\` needs ${name}.`;
  return null;
}

export interface Runner {
  readonly cli: string;
  readonly cwd: string;
  readonly log: Writable;
  readonly timeoutMs?: number;
}

const CLI = fileURLToPath(
  new URL(import.meta.url.endsWith('.ts') ? './cli.ts' : './cli.js', import.meta.url),
);
const TIMEOUT_MS = 120_000;
const DRAIN_MS = 30_000;
const AT_ONCE = 4;
const running = new Set<ChildProcess>();
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
let busy = 0;
let writing = false;
const waiting: (() => void)[] = [];

async function turn(writes: boolean): Promise<() => void> {
  for (;;) {
    if (busy < AT_ONCE && !writing && (!writes || busy === 0)) break;
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  busy += 1;
  if (writes) writing = true;
  return () => {
    busy -= 1;
    if (writes) writing = false;
    for (const wake of waiting.splice(0)) wake();
  };
}

interface Ran {
  readonly ended: 'done' | 'timeout' | 'cancelled' | 'failed';
  readonly code: number | null;
  readonly out: string;
  readonly err: string;
}

function run(runner: Runner, argv: readonly string[], signal?: AbortSignal): Promise<Ran> {
  return new Promise((resolve) => {
    try {
      const child = execFile(
        process.execPath,
        [...process.execArgv, runner.cli, ...argv, '--json'],
        {
          cwd: runner.cwd,
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
          timeout: runner.timeoutMs ?? TIMEOUT_MS,
          killSignal: 'SIGKILL',
          ...(signal === undefined ? {} : { signal }),
        },
        (error, stdout, stderr) => {
          running.delete(child);
          if (stderr) runner.log.write(stderr);
          if (error === null) return resolve({ ended: 'done', code: 0, out: stdout, err: stderr });
          const ended = signal?.aborted
            ? 'cancelled'
            : error.killed && error.signal === 'SIGKILL'
              ? 'timeout'
              : 'done';
          resolve({
            ended,
            code: typeof error.code === 'number' ? error.code : null,
            out: stdout,
            err: stderr,
          });
        },
      );
      running.add(child);
    } catch (error) {
      resolve({
        ended: 'failed',
        code: null,
        out: '',
        err: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

const refusal = (code: string, says: string) => ({
  content: [{ type: 'text', text: JSON.stringify({ v: 1, ok: false, error: { code, says } }) }],
  isError: true,
});

const tail = (said: string) => said.trim().split('\n').slice(-3).join(' ').slice(-400);

export async function callTool(
  name: string,
  given: unknown,
  runner: Runner = { cli: CLI, cwd: process.cwd(), log: process.stderr },
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  const tool = TOOLS.find((entry) => entry.name === name);
  if (tool === undefined) return null;
  const problem = problemWith(tool, given);
  if (problem !== null) return usage(problem);
  const args = (given ?? {}) as Record<string, unknown>;
  const done = await turn(!tool.readOnly && args.lock === true);
  const ran = await run(runner, tool.argv(args), signal).finally(done);
  if (ran.ended === 'timeout')
    return refusal(
      'timeout',
      `rolecast ${tool.name} ran past ${(runner.timeoutMs ?? TIMEOUT_MS) / 1000} s, and was stopped.`,
    );
  if (ran.ended === 'cancelled') return refusal('cancelled', `rolecast ${tool.name} was cancelled.`);
  if (ran.ended === 'failed') return refusal('internal', `rolecast ${tool.name} couldn't start: ${ran.err}`);
  let answer: unknown;
  try {
    answer = JSON.parse(ran.out);
  } catch {
    return refusal(
      'internal',
      `rolecast ${tool.name} answered with no JSON, and exited ${ran.code ?? 'on a signal'}${ran.err.trim() === '' ? '' : `: ${tail(ran.err)}`}`,
    );
  }
  if (ran.code === 0 || ran.code === 1)
    return {
      content: [{ type: 'text', text: JSON.stringify(answer) }],
      structuredContent: answer,
      isError: false,
    };
  return { content: [{ type: 'text', text: JSON.stringify(answer) }], isError: true };
}

interface Message {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: { name?: unknown; arguments?: unknown; protocolVersion?: unknown } | null;
}

async function reply(
  message: Message,
  runner?: Runner,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  const id = message.id;
  const answer = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const fail = (code: number, said: string) => ({
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code, message: said },
  });
  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string')
    return id === undefined || message.method === undefined ? null : fail(-32600, 'Invalid request');
  if (id === undefined) return null;
  const params = message.params ?? {};
  switch (message.method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return answer({
        protocolVersion: PROTOCOL_VERSIONS.find((version) => version === asked) ?? PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'rolecast', version: VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return answer({});
    case 'tools/list':
      return answer({ tools: toolList() });
    case 'tools/call': {
      if (typeof params.name !== 'string') return fail(-32602, 'Name the tool to call.');
      let result: Record<string, unknown> | null;
      try {
        result = await callTool(params.name, params.arguments, runner, signal);
      } catch (error) {
        return fail(
          -32603,
          `rolecast couldn't run ${params.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return result === null ? fail(-32602, `rolecast has no ${params.name} tool.`) : answer(result);
    }
    default:
      return fail(-32601, `rolecast's server has no method ${message.method}.`);
  }
}

export async function serve(
  input: Readable = process.stdin,
  output: Writable = process.stdout,
  runner?: Runner,
): Promise<void> {
  const write = output.write.bind(output);
  if (output === process.stdout)
    process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
  const stopAll = () => {
    for (const child of running) child.kill('SIGKILL');
  };
  const stopped = (signal: NodeJS.Signals) => {
    stopAll();
    for (const each of SIGNALS) process.removeListener(each, stopped);
    process.kill(process.pid, signal);
  };
  process.once('exit', stopAll);
  for (const signal of SIGNALS) process.once(signal, stopped);
  const send = (message: unknown) => write(`${JSON.stringify(message)}\n`);
  const working = new Map<unknown, AbortController>();
  const pending = new Set<Promise<void>>();
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (line.trim() === '') continue;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      continue;
    }
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
      continue;
    }
    const asked = message as Message & { params?: { requestId?: unknown } | null };
    if (asked.method === 'notifications/cancelled') {
      working.get(asked.params?.requestId)?.abort();
      continue;
    }
    const controller = new AbortController();
    if (asked.id !== undefined) working.set(asked.id, controller);
    const task = reply(asked, runner, controller.signal)
      .then((response) => {
        if (response !== null && !controller.signal.aborted) send(response);
      })
      .catch((error: unknown) => {
        if (asked.id !== undefined)
          send({ jsonrpc: '2.0', id: asked.id, error: { code: -32603, message: String(error) } });
      })
      .finally(() => {
        working.delete(asked.id);
        pending.delete(task);
      });
    pending.add(task);
  }
  let drained: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.all(pending),
    new Promise<void>((resolve) => {
      drained = setTimeout(() => {
        for (const controller of working.values()) controller.abort();
        resolve();
      }, DRAIN_MS);
      drained.unref();
    }),
  ]);
  clearTimeout(drained);
  await Promise.all(pending);
  process.removeListener('exit', stopAll);
  for (const signal of SIGNALS) process.removeListener(signal, stopped);
}
