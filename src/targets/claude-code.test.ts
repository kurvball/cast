import { describe, expect, it } from 'vitest';
import { group, identity, knowledge, protocol, role, rules, task, tool } from '../role.ts';
import { render } from '../render.ts';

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
      protocol('---'),
      group('\n', [task.run((input: Input) => `Ask: ${input.ask}`), protocol('Call finish_up when done.')]),
    ],
    end: '\n',
    tools: [finish],
    toolServer: 'desk',
    contract: { endsWith: 'finish_up' },
    native: {
      'claude-code': {
        settingSources: 'project,local',
        permissionMode: 'default',
        disallowedTools: ['Bash', 'Write'],
      },
    },
    examples: [{ name: 'one', input: { ask: 'Tidy up.', place: 'Home' } }],
    ...extra,
  });

const launch = {
  settings: '/s.json',
  toolServerConfig: '/desk.json',
  mcpConfig: ['/more.json'],
  addDirs: ['/a', '/b'],
};

describe('the claude-code rendering', () => {
  it('writes every section in order into the first message, ending with the role’s end', () => {
    const rendering = render(helper(), { ask: 'Tidy up.', place: 'Home' }, 'claude-code');
    expect(rendering.firstMessage).toBe(
      'You help.\n\nPlace: Home\n\n---\n\nAsk: Tidy up.\nCall finish_up when done.\n',
    );
    expect(render(helper(), { ask: 'Tidy up.' }, 'claude-code').firstMessage).toBe(
      'You help.\n\n---\n\nAsk: Tidy up.\nCall finish_up when done.\n',
    );
  });

  it('gives the arguments in order, from the first flag to the message', () => {
    const rendering = render(
      helper({ defaults: { model: 'claude-opus-5-5', effort: 'xhigh' } }),
      { ask: 'A' },
      'claude-code',
      {
        'claude-code': { launch },
      },
    );
    expect(rendering.args).toEqual([
      '--setting-sources',
      'project,local',
      '--settings',
      '/s.json',
      '--model',
      'claude-opus-5-5',
      '--effort',
      'xhigh',
      '--mcp-config',
      '/desk.json',
      '/more.json',
      '--allowedTools',
      'mcp__desk',
      '--disallowedTools',
      'Bash,Write',
      '--add-dir',
      '/a',
      '--add-dir',
      '/b',
      '--permission-mode',
      'default',
      '--',
      rendering.firstMessage,
    ]);
  });

  it('allows the tool server only when its config file is given, and renders no model flag without a model', () => {
    const args = render(helper(), { ask: 'A' }, 'claude-code', {
      'claude-code': { launch: { mcpConfig: ['/more.json'] } },
    }).args;
    expect(args).not.toContain('--allowedTools');
    expect(args).not.toContain('--model');
    expect(args.slice(args.indexOf('--mcp-config'), args.indexOf('--mcp-config') + 2)).toEqual([
      '--mcp-config',
      '/more.json',
    ]);
  });

  it('moves the fixed and per-project sections to the system prompt when asked', () => {
    const split = helper({
      told: [
        identity('You help.'),
        knowledge.project((input: Input) => `Place: ${input.place}`),
        task.run((input: Input) => `Ask: ${input.ask}`),
      ],
    });
    const rendering = render(split, { ask: 'A', place: 'Home' }, 'claude-code', {
      'claude-code': { systemPrompt: 'append' },
    });
    expect(rendering.systemPrompt).toEqual({ mode: 'append', text: 'You help.\n\nPlace: Home' });
    expect(rendering.firstMessage).toBe('Ask: A\n');
    const at = rendering.args.indexOf('--append-system-prompt');
    expect(rendering.args.slice(at, at + 2)).toEqual(['--append-system-prompt', 'You help.\n\nPlace: Home']);
    expect(rendering.args.slice(-2)).toEqual(['--', 'Ask: A\n']);
    const replaced = render(split, { ask: 'A', place: 'H' }, 'claude-code', {
      'claude-code': { systemPrompt: 'replace' },
    });
    expect(replaced.args).toContain('--system-prompt');
  });

  it('refuses to split a group that mixes per-run and fixed sections, and options it does not know', () => {
    expect(() =>
      render(helper(), { ask: 'A' }, 'claude-code', { 'claude-code': { systemPrompt: 'append' } }),
    ).toThrow(/mixes per-run sections/);
    const options = (value: unknown) => ({ 'claude-code': value }) as Parameters<typeof render>[3];
    expect(() => render(helper(), { ask: 'A' }, 'claude-code', options({ launch: { settings: 3 } }))).toThrow(
      /is a file's path/,
    );
    expect(() => render(helper(), { ask: 'A' }, 'claude-code', options({ lunch: {} }))).toThrow(
      /have no `lunch`/,
    );
  });

  it('refuses an empty system prompt, an empty first message, an effort with no model, and a tool server file with no server', () => {
    const allRun = helper({ told: [task.run((input: Input) => input.ask)] });
    expect(() =>
      render(allRun, { ask: 'A' }, 'claude-code', { 'claude-code': { systemPrompt: 'replace' } }),
    ).toThrow(/no system prompt to give/);
    const allFixed = helper({ told: [identity('Only fixed.')], examples: [] });
    expect(() =>
      render(allFixed, { ask: 'A' }, 'claude-code', { 'claude-code': { systemPrompt: 'append' } }),
    ).toThrow(/nothing per-run is left/);
    expect(() =>
      render(helper(), { ask: 'A' }, 'claude-code', { 'claude-code': { effort: 'high' } }),
    ).toThrow(/an effort needs a model/);
    const serverless = helper({ toolServer: undefined, tools: [], contract: { none: true } });
    expect(() =>
      render(serverless, { ask: 'A' }, 'claude-code', {
        'claude-code': { launch: { toolServerConfig: '/x.json' } },
      }),
    ).toThrow(/names no toolServer/);
    expect(() =>
      render(helper(), { ask: 'A' }, 'claude-code', { 'claude-code': { launch: { settings: '' } } }),
    ).toThrow(/is a file's path/);
  });

  it('puts --system-prompt where --append-system-prompt goes, and native allowed tools with no tool server', () => {
    const split = helper({ told: [identity('F.'), task.run((input: Input) => input.ask)] });
    const args = render(split, { ask: 'A' }, 'claude-code', {
      'claude-code': { systemPrompt: 'replace' },
    }).args;
    expect(args.slice(args.indexOf('--system-prompt'), args.indexOf('--system-prompt') + 2)).toEqual([
      '--system-prompt',
      'F.',
    ]);
    const native = helper({
      toolServer: undefined,
      tools: [],
      contract: { none: true },
      native: { 'claude-code': { allowedTools: ['Read'] } },
    });
    expect(render(native, { ask: 'A' }, 'claude-code').args.slice(0, 2)).toEqual(['--allowedTools', 'Read']);
  });

  it('hashes what the agent is told, not the per-launch file names', () => {
    const one = render(helper(), { ask: 'A' }, 'claude-code', { 'claude-code': { launch } });
    const other = render(helper(), { ask: 'A' }, 'claude-code', {
      'claude-code': { launch: { ...launch, settings: '/other.json' } },
    });
    expect(one.hash).toBe(other.hash);
    expect(render(helper(), { ask: 'B' }, 'claude-code').hash).not.toBe(
      render(helper(), { ask: 'A' }, 'claude-code').hash,
    );
    expect(render(helper({ defaults: { model: 'm' } }), { ask: 'A' }, 'claude-code').hash).not.toBe(
      render(helper(), { ask: 'A' }, 'claude-code').hash,
    );
  });

  it('keeps a rules section that sits after the task where it was written', () => {
    const late = helper({ told: [task.run((input: Input) => input.ask), rules('Be careful.')] });
    expect(render(late, { ask: 'A' }, 'claude-code').firstMessage).toBe('A\n\nBe careful.\n');
  });
});
