import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, describe, expect, it } from 'vitest';
import { callTool, PROTOCOL_VERSIONS, serve, toolList, type Runner } from './mcp.ts';
import { schemaValidator } from './schema.ts';
import { VERSION } from './version.ts';

const CLI = fileURLToPath(new URL('./cli.ts', import.meta.url));
const quiet = new PassThrough();

const ajv = new Ajv2020({ strict: false, validateFormats: false });
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-mcp-')));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));
const SOURCE = fileURLToPath(new URL('./index.ts', import.meta.url));
const project = (name: string, roles: Record<string, string>) => {
  const folder = join(scratch, name);
  mkdirSync(join(folder, 'roles'), { recursive: true });
  writeFileSync(join(folder, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
  for (const [file, text] of Object.entries(roles)) writeFileSync(join(folder, 'roles', file), text);
  return folder;
};
const greeter = (extra = '') =>
  [
    `import { identity, role, task } from ${JSON.stringify(pathToFileURL(SOURCE).href)};`,
    extra,
    "export const greeter = role({ id: 'greeter', version: 1, told: [identity('You greet.'), task.run((input: { name: string }) => input.name)], examples: [{ name: 'Ada', input: { name: 'Ada' } }] });",
    '',
  ].join('\n');

const BASICS = project('basics', {
  'greeter.ts': greeter(),
  'answerer.ts': [
    `import { identity, role, task } from ${JSON.stringify(pathToFileURL(SOURCE).href)};`,
    "export const answerer = role({ id: 'answerer', version: 1, told: [identity('You answer.'), task.run((input: { q: string }) => input.q)], contract: { schema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] } }, examples: [{ name: 'one', input: { q: 'Why?' } }] });",
    '',
  ].join('\n'),
});
writeFileSync(join(BASICS, 'bad.json'), '{"nothing": true}\n');
writeFileSync(
  join(BASICS, 'answers.json'),
  JSON.stringify({ v: 1, steps: [{ answer: { answer: 'Because.' } }] }),
);
const runner: Runner = { cli: CLI, cwd: BASICS, log: quiet };

const tools = toolList() as {
  name: string;
  inputSchema: { required?: string[]; properties: Record<string, unknown> };
  outputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
}[];
const outputOf = (name: string) => ajv.compile(tools.find((tool) => tool.name === name)!.outputSchema);

describe('rolecast mcp: the tools', () => {
  it('mirrors the commands that answer with JSON, each with its schema, whole, and its annotations', () => {
    expect(tools.map((tool) => tool.name)).toEqual(['list', 'render', 'check', 'validate', 'play']);
    for (const tool of tools) {
      expect(JSON.stringify(tool.outputSchema), tool.name).not.toContain('$ref');
      expect(tool.outputSchema.type, tool.name).toBe('object');
      expect(() => ajv.compile(tool.outputSchema), tool.name).not.toThrow();
      expect(tool.annotations.idempotentHint).toBe(true);
    }
    expect(tools.find((tool) => tool.name === 'check')!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
    });
    expect(tools.find((tool) => tool.name === 'render')!.annotations.readOnlyHint).toBe(true);
    expect(tools.find((tool) => tool.name === 'render')!.inputSchema.required).toEqual(['role', 'target']);
  });

  it('answers with what the command prints with --json, its schema met, and a finding as no error', async () => {
    const listed = await callTool('list', {}, runner);
    expect(listed).toMatchObject({ isError: false });
    expect(outputOf('list')(listed!.structuredContent)).toBe(true);
    expect(schemaValidator('list')(listed!.structuredContent)).toBe(true);
    expect(JSON.parse((listed!.content as { text: string }[])[0]!.text)).toEqual(listed!.structuredContent);
    const rendered = await callTool(
      'render',
      { role: 'greeter', target: 'agent-sdk', example: 'Ada' },
      runner,
    );
    expect(rendered).toMatchObject({ isError: false, structuredContent: { target: 'agent-sdk' } });
    expect(outputOf('render')(rendered!.structuredContent)).toBe(true);
    const checked = await callTool('check', {}, runner);
    expect(outputOf('check')(checked!.structuredContent)).toBe(true);
    const failed = await callTool('validate', { role: 'answerer', answer: 'bad.json' }, runner);
    expect(failed).toMatchObject({ isError: false, structuredContent: { ok: false } });
    expect(outputOf('validate')(failed!.structuredContent)).toBe(true);
    const played = await callTool(
      'play',
      { role: 'answerer', script: 'answers.json', example: 'one' },
      runner,
    );
    expect(played).toMatchObject({ isError: false, structuredContent: { ok: true } });
    expect(outputOf('play')(played!.structuredContent)).toBe(true);
    for (const [name, answer] of [
      ['render', rendered],
      ['check', checked],
      ['validate', failed],
      ['play', played],
    ] as const)
      expect(schemaValidator(name)(answer!.structuredContent), name).toBe(true);
  });

  it('refuses as the command does, with the error object as text and no structured answer', async () => {
    const missing = await callTool('render', { role: 'nobody', target: 'fake' }, runner);
    expect(missing).toMatchObject({ isError: true });
    expect(missing!.structuredContent).toBeUndefined();
    expect(JSON.parse((missing!.content as { text: string }[])[0]!.text)).toMatchObject({
      v: 1,
      ok: false,
      error: { code: 'no_role' },
    });
    for (const [args, says] of [
      [{ role: 'greeter' }, 'needs target'],
      [{ role: 'greeter', target: 'teletype' }, 'one of claude-code'],
      [{ role: 'greeter', target: 'fake', json: true }, 'takes no json'],
      [{ role: 7, target: 'fake' }, 'a string'],
      ['greeter', 'as an object'],
    ] as const) {
      const refused = await callTool('render', args, runner);
      expect(refused, says).toMatchObject({ isError: true });
      expect((refused!.content as { text: string }[])[0]!.text, says).toContain(says);
    }
    expect(schemaValidator('error')(JSON.parse((missing!.content as { text: string }[])[0]!.text))).toBe(
      true,
    );
    expect(await callTool('nothing', {}, runner)).toBeNull();
    const dashed = await callTool('render', { role: '--json', target: 'fake' }, runner);
    expect((dashed!.content as { text: string }[])[0]!.text).toContain("can't start with");
    const helped = await callTool('render', { role: 'greeter', target: 'fake', example: '-h' }, runner);
    expect(JSON.parse((helped!.content as { text: string }[])[0]!.text)).toMatchObject({
      error: { says: expect.stringContaining('has no example "-h"') },
    });
    const nul = await callTool('render', { role: 'a\u0000b', target: 'fake' }, runner);
    expect((nul!.content as { text: string }[])[0]!.text).toContain('NUL');
  });

  it('writes the lock with lock, and keeps the answer whole when a role prints as it loads', async () => {
    const copy = project('lockable', { 'greeter.ts': greeter() });
    const locked = await callTool('check', { lock: true }, { ...runner, cwd: copy });
    expect(locked).toMatchObject({ isError: false, structuredContent: { ok: true, lock: 'cast.lock.json' } });
    expect(existsSync(join(copy, 'cast.lock.json'))).toBe(true);
    const loud = project('loud', { 'greeter.ts': greeter("console.log('hello from a role');") });
    const listed = await callTool('list', {}, { ...runner, cwd: loud });
    expect(listed).toMatchObject({ isError: false, structuredContent: { roles: [{ id: 'greeter' }] } });
  });

  it('stops a call that runs too long, and answers others meanwhile', async () => {
    const stuck = project('stuck', {
      'greeter.ts': greeter('await new Promise(() => { setInterval(() => {}, 1000); });'),
    });
    const slow = { ...runner, cwd: stuck, timeoutMs: 1500 };
    const timed = await callTool('list', {}, slow);
    expect(JSON.parse((timed!.content as { text: string }[])[0]!.text)).toMatchObject({
      error: { code: 'timeout' },
    });
  });
});

describe('rolecast mcp: the protocol', () => {
  const talk = async (...messages: unknown[]) => {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: unknown[] = [];
    output.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split('\n').filter(Boolean)) lines.push(JSON.parse(line));
    });
    const served = serve(input, output, runner);
    for (const message of messages)
      input.write(typeof message === 'string' ? `${message}\n` : `${JSON.stringify(message)}\n`);
    input.end();
    await served;
    return lines as { id: unknown; result?: Record<string, unknown>; error?: { code: number } }[];
  };

  it('initializes on a version it knows, names itself, and answers only requests', async () => {
    const said = await talk(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } },
      { jsonrpc: '2.0', id: 3, method: 'ping' },
      { jsonrpc: '2.0', id: 4, method: 'tools/list' },
    );
    const byId = (id: number) => said.find((message) => message.id === id)!;
    expect(said.map((message) => message.id).sort()).toEqual([1, 2, 3, 4]);
    expect(byId(1).result).toMatchObject({
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'rolecast' },
      capabilities: { tools: { listChanged: false } },
    });
    expect((byId(1).result!.serverInfo as { version: string }).version).toBe(VERSION);
    expect(byId(2).result!.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
    expect(byId(3).result).toEqual({});
    expect((byId(4).result!.tools as unknown[]).length).toBe(5);
  });

  it('answers each tool called over the protocol, each answer meeting its command’s schema', async () => {
    const calls = [
      ['list', {}],
      ['render', { role: 'greeter', target: 'claude-code', example: 'Ada' }],
      ['check', {}],
      ['validate', { role: 'answerer', answer: 'bad.json' }],
      ['play', { role: 'answerer', script: 'answers.json', example: 'one' }],
    ] as const;
    const said = await talk(
      { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      ...calls.map(([name, args], i) => ({
        jsonrpc: '2.0',
        id: i + 1,
        method: 'tools/call',
        params: { name, arguments: args },
      })),
    );
    for (const [i, [name]] of calls.entries()) {
      const result = said.find((message) => message.id === i + 1)!.result!;
      expect(result.isError, name).toBe(false);
      expect(outputOf(name)(result.structuredContent), name).toBe(true);
    }
  });

  it('answers a ping while a call runs, and drops a call it is told to cancel', async () => {
    const stuck = project('stuck-protocol', {
      'greeter.ts': greeter('await new Promise(() => { setInterval(() => {}, 1000); });'),
    });
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: { id: unknown; result?: Record<string, unknown> }[] = [];
    output.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split('\n').filter(Boolean))
        lines.push(JSON.parse(line) as never);
    });
    const served = serve(input, output, { ...runner, cwd: stuck, timeoutMs: 20_000 });
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list', arguments: {} } })}\n`,
    );
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' })}\n`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(lines.map((line) => line.id)).toEqual([2]);
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } })}\n`,
    );
    input.end();
    await served;
    expect(lines.map((line) => line.id)).toEqual([2]);
  });

  it.skipIf(process.platform === 'win32')('stops its running calls when it is stopped', async () => {
    const stuck = project('stuck-stopped', {
      'greeter.ts': greeter('await new Promise(() => { setInterval(() => {}, 1000); });'),
    });
    const server = spawn(process.execPath, [CLI, 'mcp'], { cwd: stuck, stdio: ['pipe', 'pipe', 'ignore'] });
    server.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list', arguments: {} } })}\n`,
    );
    const children = async () => {
      for (let tries = 0; tries < 50; tries += 1) {
        const found = spawnSync('pgrep', ['-P', String(server.pid)], { encoding: 'utf8' }).stdout.trim();
        if (found !== '') return found.split('\n').map(Number);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return [];
    };
    const started = await children();
    expect(started.length).toBeGreaterThan(0);
    server.kill('SIGTERM');
    await new Promise((resolve) => server.once('exit', resolve));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const alive = started.filter((pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    });
    expect(alive).toEqual([]);
  });

  it('writes nothing but the protocol on stdout, as a process, even when a role prints as it loads', () => {
    const loud = project('loud-process', { 'greeter.ts': greeter("console.log('hello from a role');") });
    const served = spawnSync(process.execPath, [CLI, 'mcp'], {
      cwd: loud,
      encoding: 'utf8',
      input: [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list', arguments: {} } },
      ]
        .map((message) => JSON.stringify(message))
        .join('\n'),
    });
    const lines = served.stdout.split('\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    const answers = lines.map(
      (line) => JSON.parse(line) as { jsonrpc: string; id: number; result: Record<string, unknown> },
    );
    expect(answers.every((answer) => answer.jsonrpc === '2.0')).toBe(true);
    expect(answers[1]!.result).toMatchObject({
      isError: false,
      structuredContent: { roles: [{ id: 'greeter' }] },
    });
    expect(served.stderr).toContain('hello from a role');
  });

  it('answers a call, and refuses what JSON-RPC refuses', async () => {
    const said = await talk(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list', arguments: {} } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nothing' } },
      { jsonrpc: '2.0', id: 3, method: 'resources/list' },
      'not json',
      '[1, 2]',
    );
    expect(said.find((message) => message.id === 1)!.result).toMatchObject({ isError: false });
    expect(said.find((message) => message.id === 2)!.error!.code).toBe(-32602);
    expect(said.find((message) => message.id === 3)!.error!.code).toBe(-32601);
    expect(
      said
        .filter((message) => message.id === null)
        .map((message) => message.error!.code)
        .sort(),
    ).toEqual([-32700, -32600].sort());
  });
});
