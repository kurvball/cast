import { describe, expect, it } from 'vitest';
import { group, identity, knowledge, protocol, role, task, tool } from '../role.ts';
import { render } from '../render.ts';
import { toldLink } from '../told-link.ts';

interface Input {
  ask: string;
  place?: string;
}

const finish = tool({ name: 'finish_up', description: 'Ends it.', inputSchema: { type: 'object' } });
const helper = (extra: Partial<Parameters<typeof role<Input>>[0]> = {}) =>
  role<Input>({
    id: 'helper',
    version: 1,
    told: [
      identity('You help.'),
      knowledge.project((input: Input) => (input.place === undefined ? null : `Place: ${input.place}`)),
      protocol('Call finish_up when done.'),
      task.run((input: Input) => `Ask: ${input.ask}`),
    ],
    end: '\n',
    tools: [finish],
    toolServer: 'desk',
    contract: { endsWith: 'finish_up' },
    defaults: { model: 'claude-opus-5-5', effort: 'high' },
    native: {
      'claude-code': {
        settingSources: 'project,local',
        permissionMode: 'default',
        allowedTools: ['Read'],
        disallowedTools: ['Bash', 'Write'],
      },
    },
    examples: [{ name: 'one', input: { ask: 'Tidy up.', place: 'Home' } }],
    ...extra,
  });

const asked = { ask: 'Tidy up.', place: 'Home' };
const desk = { type: 'stdio' as const, command: 'node', args: ['desk.mjs'] };
const launch = {
  settings: '/s.json',
  toolServer: desk,
  mcpServers: { docs: { type: 'http' as const, url: 'http://localhost:4000/mcp' } },
  additionalDirectories: ['/a', '/b'],
};

describe('the Agent SDK rendering', () => {
  it('gives the prompt and the options query() takes, named and ordered as the SDK names them', () => {
    const rendering = render(helper(), asked, 'agent-sdk', { 'agent-sdk': { launch } });
    expect(rendering.prompt).toBe('You help.\n\nPlace: Home\n\nCall finish_up when done.\n\nAsk: Tidy up.\n');
    expect(JSON.stringify(rendering.options)).toBe(
      JSON.stringify({
        systemPrompt: { type: 'preset', preset: 'claude_code' },
        model: 'claude-opus-5-5',
        effort: 'high',
        settingSources: ['project', 'local'],
        settings: '/s.json',
        mcpServers: { desk, docs: launch.mcpServers.docs },
        allowedTools: ['mcp__desk', 'Read'],
        disallowedTools: ['Bash', 'Write'],
        additionalDirectories: ['/a', '/b'],
        permissionMode: 'default',
      }),
    );
  });

  it('tells the agent what the Claude Code CLI rendering tells it, in each system prompt mode', () => {
    for (const mode of ['none', 'append', 'replace'] as const) {
      const sdk = render(helper(), asked, 'agent-sdk', { 'agent-sdk': { systemPrompt: mode } });
      const cli = render(helper(), asked, 'claude-code', { 'claude-code': { systemPrompt: mode } });
      expect(sdk.prompt, mode).toBe(cli.firstMessage);
      const text = cli.systemPrompt?.text;
      expect(sdk.options.systemPrompt, mode).toEqual(
        mode === 'replace'
          ? text
          : { type: 'preset', preset: 'claude_code', ...(mode === 'append' ? { append: text } : {}) },
      );
    }
  });

  it('allows the role’s tool server even when the host serves it in process, and gives no options it has none of', () => {
    const plain = role<Input>({
      id: 'plain',
      version: 1,
      told: [task.run((input: Input) => input.ask)],
      examples: [{ name: 'one', input: { ask: 'Hi.' } }],
    });
    expect(render(plain, { ask: 'Hi.' }, 'agent-sdk').options).toEqual({
      systemPrompt: { type: 'preset', preset: 'claude_code' },
    });
    const served = render(helper(), asked, 'agent-sdk');
    expect(served.options.allowedTools).toEqual(['mcp__desk', 'Read']);
    expect(served.options.mcpServers).toBeUndefined();
  });

  it('hashes what the agent is told and may do, never the launch’s paths or servers', () => {
    const one = render(helper(), asked, 'agent-sdk', { 'agent-sdk': { launch } });
    const other = render(helper(), asked, 'agent-sdk', {
      'agent-sdk': { launch: { settings: '/elsewhere.json', toolServer: { command: 'deno' } } },
    });
    expect(other.hash).toBe(one.hash);
    expect(render(helper(), { ask: 'Other.' }, 'agent-sdk').hash).not.toBe(one.hash);
    expect(render(helper(), asked, 'agent-sdk', { 'agent-sdk': { effort: 'low' } }).hash).not.toBe(one.hash);
    expect(JSON.stringify(render(helper(), asked, 'agent-sdk', { 'agent-sdk': { launch } }))).toBe(
      JSON.stringify(one),
    );
    expect(toldLink(one)).toEqual({ role: one.role, rendering: one.hash, target: 'agent-sdk' });
  });

  it('refuses what the SDK would not take, and what would lose the role’s text', () => {
    const refused =
      (options: unknown, made = helper()) =>
      () =>
        render(made, asked, 'agent-sdk', { 'agent-sdk': options as never });
    expect(refused({ mdoel: 'x' })).toThrow(/have no `mdoel`/);
    expect(refused({ effort: 'extreme' })).toThrow(/effort is one of low, medium, high, xhigh, max/);
    expect(refused({ systemPrompt: 'both' })).toThrow(/none, append or replace/);
    expect(refused({ launch: { mcpConfig: ['/x.json'] } })).toThrow(/launch values have no `mcpConfig`/);
    expect(refused({ launch: { toolServer: '/desk.json' } })).toThrow(/tool server's config, as an object/);
    expect(refused({ launch: { mcpServers: { docs: { type: 'http' } } } })).toThrow(/maps each server name/);
    expect(refused({}, helper({ native: { 'claude-code': { permissionMode: 'yolo' } } }))).toThrow(/"yolo"/);
    expect(refused({ launch: { mcpServers: { desk } } })).toThrow(/give its config as toolServer/);
    expect(refused({ launch: { toolServer: desk } }, helper({ toolServer: undefined }))).toThrow(
      /names no toolServer/,
    );
    expect(refused({}, helper({ defaults: { model: 'm', effort: 'turbo' } }))).toThrow(/"turbo"/);
    expect(refused({}, helper({ native: { 'claude-code': { settingSources: 'project,team' } } }))).toThrow(
      /names "team"/,
    );
    const mixed = helper({
      told: [identity('I.'), group('\n', [protocol('Fixed.'), task.run((input: Input) => input.ask)])],
    });
    expect(refused({ systemPrompt: 'append' }, mixed)).toThrow(/mixes per-run sections/);
    const fixedOnly = helper({ told: [identity('Only fixed.')], end: '' });
    expect(refused({ systemPrompt: 'append' }, fixedOnly)).toThrow(/nothing is left for the prompt/);
  });
});
