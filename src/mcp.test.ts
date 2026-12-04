import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { callTool, PROTOCOL_VERSIONS, serve, toolList, type Runner } from './mcp.ts';

const EXAMPLES = fileURLToPath(new URL('../examples/', import.meta.url));
const CLI = fileURLToPath(new URL('./cli.ts', import.meta.url));
const quiet = new PassThrough();
const runner: Runner = { cli: CLI, cwd: EXAMPLES, log: quiet };
const ajv = new Ajv2020({ strict: false, validateFormats: false });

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
    expect(JSON.parse((listed!.content as { text: string }[])[0]!.text)).toEqual(listed!.structuredContent);
    const rendered = await callTool(
      'render',
      { role: 'developer', target: 'agent-sdk', example: 'a first try' },
      runner,
    );
    expect(rendered).toMatchObject({ isError: false, structuredContent: { target: 'agent-sdk' } });
    expect(outputOf('render')(rendered!.structuredContent)).toBe(true);
    const checked = await callTool('check', {}, runner);
    expect(outputOf('check')(checked!.structuredContent)).toBe(true);
    const failed = await callTool('validate', { role: 'idea-summary', answer: 'answers/bad.json' }, runner);
    expect(failed).toMatchObject({ isError: false, structuredContent: { ok: false } });
    expect(outputOf('validate')(failed!.structuredContent)).toBe(true);
    const played = await callTool('play', { role: 'developer', script: 'scripts/finishes.json' }, runner);
    expect(played).toMatchObject({ isError: false, structuredContent: { ok: true } });
    expect(outputOf('play')(played!.structuredContent)).toBe(true);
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
      [{ role: 'developer' }, 'needs target'],
      [{ role: 'developer', target: 'teletype' }, 'one of claude-code'],
      [{ role: 'developer', target: 'fake', json: true }, 'takes no json'],
      [{ role: 7, target: 'fake' }, 'a string'],
      ['developer', 'as an object'],
    ] as const) {
      const refused = await callTool('render', args, runner);
      expect(refused, says).toMatchObject({ isError: true });
      expect((refused!.content as { text: string }[])[0]!.text, says).toContain(says);
    }
    expect(await callTool('nothing', {}, runner)).toBeNull();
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
    expect(said.map((message) => message.id)).toEqual([1, 2, 3, 4]);
    expect(said[0]!.result).toMatchObject({
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'rolecast' },
      capabilities: { tools: { listChanged: false } },
    });
    expect(said[1]!.result!.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
    expect(said[2]!.result).toEqual({});
    expect((said[3]!.result!.tools as unknown[]).length).toBe(5);
  });

  it('answers each tool called over the protocol, each answer meeting its command’s schema', async () => {
    const calls = [
      ['list', {}],
      ['render', { role: 'developer', target: 'claude-code', example: 'a first try' }],
      ['check', {}],
      ['validate', { role: 'idea-summary', answer: 'answers/bad.json' }],
      ['play', { role: 'developer', script: 'scripts/finishes.json' }],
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

  it('answers a call, and refuses what JSON-RPC refuses', async () => {
    const said = await talk(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list', arguments: {} } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nothing' } },
      { jsonrpc: '2.0', id: 3, method: 'resources/list' },
      'not json',
      '[1, 2]',
    );
    expect(said[0]!.result).toMatchObject({ isError: false });
    expect(said.slice(1).map((message) => message.error!.code)).toEqual([-32602, -32601, -32700, -32600]);
  });
});
