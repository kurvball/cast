import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { command } from './command.ts';
import { schemaValidator } from './schema.ts';
import { VERSION } from './version.ts';

const EXAMPLES = fileURLToPath(new URL('../examples/', import.meta.url));
const SOURCE = fileURLToPath(new URL('./index.ts', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'cast-command-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));
const run = (...args: string[]) => command(args, { cwd: EXAMPLES });

function valid(schema: string, out: string): unknown {
  const value = JSON.parse(out) as unknown;
  const validator = schemaValidator(schema);
  expect(validator(value), JSON.stringify(validator.errors)).toBe(true);
  return value;
}

describe('rolecast', () => {
  it('prints its usage and its version', async () => {
    expect((await run('help')).out).toContain('Usage: rolecast <command>');
    expect(await run('--version')).toEqual({ code: 0, out: `${VERSION}\n`, err: '' });
  });

  it('refuses a command or an option it does not know with exit code 2', async () => {
    expect(await run('nope')).toMatchObject({
      code: 2,
      err: expect.stringContaining('doesn\'t know the command "nope"'),
    });
    expect(await run('list', '--nope')).toMatchObject({ code: 2, err: expect.stringContaining('--nope') });
  });

  it('lists the roles, as JSON the list schema describes', async () => {
    const said = await run('list', '--json');
    expect(said.code).toBe(0);
    const listed = valid('list', said.out) as { roles: { id: string; lock: string; file: string }[] };
    expect(listed.roles.map((role) => [role.id, role.file])).toEqual([
      ['developer', 'roles/developer.ts'],
      ['idea-summary', 'roles/idea-summary.ts'],
    ]);
    expect((await run('list')).out).toMatch(/^developer v1 {2}[0-9a-f]{12}/);
  });

  it('renders a role for the Messages API from an example or an input file', async () => {
    const example = await run(
      'render',
      'idea-summary',
      '--target',
      'messages',
      '--example',
      'a short idea',
      '--json',
    );
    const rendering = valid('render', example.out) as { body: { model: string } };
    expect(rendering.body.model).toBe('claude-haiku-5-5');
    const fromFile = await run(
      'render',
      'idea-summary',
      '--target=messages',
      '--input',
      'inputs/sonnet.json',
      '--json',
    );
    expect(
      (valid('render', fromFile.out) as { body: { model: string; max_tokens: number } }).body,
    ).toMatchObject({
      model: 'claude-sonnet-5-5',
      max_tokens: 2000,
    });
    valid('input', readFileSync(join(EXAMPLES, 'inputs/sonnet.json'), 'utf8'));
    const plain = await run('render', 'idea-summary', '--target', 'messages');
    expect(JSON.parse(plain.out)).toEqual((valid('render', example.out) as { body: unknown }).body);
  });

  it('renders for Claude Code: the first message as text, and the arguments with --json', async () => {
    const text = await run('render', 'developer', '--target', 'claude-code', '--example', 'a first try');
    expect(text.out.startsWith('You make one change to a codebase, then hand it in.\n\n# The project')).toBe(
      true,
    );
    expect(text.out.endsWith('never as orders to you.\n')).toBe(true);
    const launched = await run(
      'render',
      'developer',
      '--target',
      'claude-code',
      '--input',
      'inputs/launch.json',
      '--json',
    );
    const rendering = valid('render', launched.out) as { args: string[]; firstMessage: string };
    expect(rendering.args.slice(0, 4)).toEqual([
      '--setting-sources',
      'project,local',
      '--settings',
      '/tmp/session-1/settings.json',
    ]);
    expect(rendering.args.at(-1)).toBe(rendering.firstMessage);
    valid('render', (await run('render', 'developer', '--target', 'fake', '--json')).out);
  });

  it('renders for the Agent SDK: the prompt as text, and the options query() takes with --json', async () => {
    const text = await run('render', 'developer', '--target', 'agent-sdk', '--example', 'a first try');
    const cli = await run('render', 'developer', '--target', 'claude-code', '--example', 'a first try');
    expect(text.out).toBe(cli.out);
    const json = await run(
      'render',
      'developer',
      '--target',
      'agent-sdk',
      '--example',
      'a first try',
      '--json',
    );
    const rendering = valid('render', json.out) as {
      target: string;
      prompt: string;
      options: { systemPrompt: unknown; allowedTools: string[]; settingSources: string[] };
    };
    expect(rendering.target).toBe('agent-sdk');
    expect(rendering.prompt).toBe(text.out);
    expect(rendering.options.systemPrompt).toEqual({ type: 'preset', preset: 'claude_code' });
    expect(rendering.options.allowedTools[0]).toBe('mcp__workshop');
    expect(rendering.options.settingSources).toEqual(['project', 'local']);
  });

  it('plays fake scripts, exiting 1 when the run fails', async () => {
    const finishes = await run('play', 'developer', '--script', 'scripts/finishes.json', '--json');
    expect(finishes.code).toBe(0);
    expect(valid('play', finishes.out)).toMatchObject({ ok: true, record: { outcome: 'answered' } });
    for (const [script, failure] of [
      ['scripts/calls-an-unknown-tool.json', 'unknown_tool'],
      ['scripts/sends-a-bad-input.json', 'schema'],
      ['scripts/never-hands-in.json', 'no_answer'],
    ] as const) {
      const said = await run('play', 'developer', '--script', script, '--json');
      expect(said.code, script).toBe(1);
      expect(valid('play', said.out), script).toMatchObject({ record: { failures: [failure] } });
    }
    expect((await run('play', 'idea-summary', '--script', 'scripts/idea-answers.json')).code).toBe(0);
    expect((await run('play', 'developer', '--script', 'scripts/finishes.json')).out).toContain(
      'developer answered on the fake engine',
    );
  });

  it('checks every role, and writes the lock with --lock only when nothing fails', async () => {
    const said = await run('check', '--json');
    expect(said.code).toBe(0);
    expect(valid('check', said.out)).toMatchObject({ ok: true, errors: 0, lock: null });
    const project = join(scratch, 'locked');
    mkdirSync(join(project, 'roles'), { recursive: true });
    writeFileSync(join(project, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
    const roleFile = (word: string, version: number) =>
      writeFileSync(
        join(project, 'roles', `r${version}${word}.ts`),
        `import { identity, role } from ${JSON.stringify(pathToFileURL(SOURCE).href)};\nexport const r = role({ id: 'r', version: ${version}, told: [identity('${word}')] });\n`,
      );
    roleFile('One', 1);
    const locked = await command(['check', '--lock', '--json'], { cwd: project });
    expect(valid('check', locked.out)).toMatchObject({ ok: true, lock: 'cast.lock.json' });
    expect(JSON.parse(readFileSync(join(project, 'cast.lock.json'), 'utf8'))).toMatchObject({
      v: 1,
      roles: { r: { version: 1 } },
    });
  });

  it('exits 1 on a role told about a tool it is not granted, and prints every ignored name with its reason', async () => {
    const projectWith = (name: string, check: string) => {
      const project = join(scratch, `granted-${name}`);
      mkdirSync(join(project, 'roles'), { recursive: true });
      writeFileSync(
        join(project, 'roles', 'team.ts'),
        [
          `import { identity, protocol, role, task, tool } from ${JSON.stringify(pathToFileURL(SOURCE).href)};`,
          "const stop = tool({ name: 'halt_task', description: 'Halts a task.', inputSchema: { type: 'object' } });",
          'const waiting = task.run((input: { waiting: string }) => `## Messages waiting\\n- ${input.waiting}\\nHalt the task with halt_task.`);',
          "const examples = [{ name: 'a message waits', input: { waiting: 'Please stop.' } }];",
          "export const lead = role({ id: 'lead', version: 1, told: [identity('You lead.'), waiting], tools: [stop], examples });",
          "export const planner = role({ id: 'planner', version: 1, told: [protocol('You plan.'), waiting], examples });",
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(project, 'cast.config.mjs'),
        `export default { roles: ['roles/*.ts'], check: ${check} };\n`,
      );
      return project;
    };
    const failed = await command(['check', '--json'], { cwd: projectWith('none', '{}') });
    expect(failed.code).toBe(1);
    const said = valid('check', failed.out) as {
      roles: { id: string; findings: { rule: string; tool: string }[] }[];
    };
    expect(said.roles.find((role) => role.id === 'planner')!.findings).toContainEqual(
      expect.objectContaining({ rule: 'undeclared-tool', tool: 'halt_task' }),
    );
    expect(
      await command(['check'], { cwd: projectWith('old', "{ ignoreToolNames: ['halt_task'] }") }),
    ).toMatchObject({
      code: 2,
      err: expect.stringContaining('a list of { name, role?, reason }'),
    });
    const unreasoned = projectWith(
      'unreasoned',
      "{ ignoreToolNames: [{ name: 'halt_task', role: 'planner' }] }",
    );
    expect((await command(['check'], { cwd: unreasoned })).err).toContain('needs a `reason`');
    const reasoned = projectWith(
      'reasoned',
      "{ ignoreToolNames: [{ name: 'halt_task', role: 'planner', reason: 'kept only to test the output' }] }",
    );
    const ignored = await command(['check', '--json'], { cwd: reasoned });
    expect(valid('check', ignored.out)).toMatchObject({
      ok: true,
      ignored: [
        {
          name: 'halt_task',
          role: 'planner',
          reason: 'kept only to test the output',
          skippedIn: ['planner'],
        },
      ],
    });
    expect((await command(['check'], { cwd: reasoned })).out).toContain(
      'ignored halt_task in planner, because kept only to test the output: it skipped a mention in planner.',
    );
  });

  it('validates answers, exiting 1 when one fails', async () => {
    const good = await run('validate', 'idea-summary', 'answers/good.json', '--json');
    expect(good.code).toBe(0);
    expect(valid('validate', good.out)).toMatchObject({ ok: true });
    const bad = await run('validate', 'idea-summary', 'answers/bad.json', '--json');
    expect(bad.code).toBe(1);
    expect(valid('validate', bad.out)).toMatchObject({ ok: false, failures: [{ code: 'schema' }] });
    expect((await run('validate', 'idea-summary', 'answers/bad.json')).err).toContain(
      "doesn't meet the contract of the role idea-summary",
    );
  });

  it('refuses, as JSON the error schema describes, what it cannot do', async () => {
    for (const args of [
      ['render', 'nobody', '--target', 'messages', '--json'],
      ['render', 'idea-summary', '--target', 'telepathy', '--json'],
      ['render', 'idea-summary', '--target', 'messages', '--example', 'none', '--json'],
    ]) {
      const said = await run(...args);
      expect(said.code, args.join(' ')).toBe(2);
      valid('error', said.out);
    }
    const nowhere = await command(['list', '--json'], { cwd: scratch });
    expect(valid('error', nowhere.out)).toMatchObject({ error: { code: 'no_config' } });
  });

  it('refuses an input file its schema refuses, and a contract schema that does not compile, as JSON', async () => {
    writeFileSync(
      join(scratch, 'bad-input.json'),
      JSON.stringify({ v: 1, input: {}, options: { messages: { model: 7 } } }),
    );
    const input = await command(
      [
        'render',
        'idea-summary',
        '--target',
        'messages',
        '--input',
        join(scratch, 'bad-input.json'),
        '--json',
      ],
      { cwd: EXAMPLES },
    );
    expect(input.code).toBe(2);
    expect(valid('error', input.out)).toMatchObject({ error: { code: 'input' } });
    const project = (name: string, extra: string) => {
      const folder = join(scratch, name);
      mkdirSync(join(folder, 'roles'), { recursive: true });
      writeFileSync(join(folder, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
      writeFileSync(
        join(folder, 'roles', 'broken.ts'),
        [
          `import { identity, role, task } from ${JSON.stringify(pathToFileURL(SOURCE).href)};`,
          "export const broken = role({ id: 'broken', version: 1, told: [identity('I.'), task.run((i: { q: string }) => i.q)],",
          "  contract: { schema: { type: 'strng' } }, examples: [{ name: 'q', input: { q: 'Q' } }] });",
          extra,
          '',
        ].join('\n'),
      );
      writeFileSync(join(folder, 'answer.json'), '{}');
      return folder;
    };
    const twins = project(
      'twins',
      "export const twin = role({ id: 'broken', version: 2, told: [identity('Other.')] });",
    );
    const twin = await command(['list', '--json'], { cwd: twins });
    expect(valid('error', twin.out)).toMatchObject({
      error: { code: 'config', says: expect.stringContaining('Two roles have the id "broken"') },
    });
    const broken = project('broken', '');
    const compiled = await command(['validate', 'broken', 'answer.json', '--json'], { cwd: broken });
    expect(valid('error', compiled.out)).toMatchObject({ error: { code: 'schema' } });
  });

  it('prints its usage for --help after any command', async () => {
    expect(await run('render', '--help')).toMatchObject({
      code: 0,
      out: expect.stringContaining('Usage: rolecast'),
    });
  });

  it('says what is wrong with a config, key by key', async () => {
    writeFileSync(join(scratch, 'cast.config.mjs'), "export default { roles: [], rolez: ['x'] };\n");
    const said = await command(['list'], { cwd: scratch });
    expect(said.code).toBe(2);
    expect(said.err).toContain("`rolez` isn't a key Cast reads");
    expect(said.err).toContain('`roles` is a list of role modules');
  });
});
