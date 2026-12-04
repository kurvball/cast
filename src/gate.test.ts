import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, describe, expect, it } from 'vitest';
import { checkRoles } from './check.ts';
import { command } from './command.ts';
import { changesOf, gateAnswer, toldOf, type Told } from './gate.ts';
import { identity, protocol, role, task } from './role.ts';
import type { Project } from './config.ts';

const SOURCE = fileURLToPath(new URL('./index.ts', import.meta.url));
const ANSWER = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../test/fixtures/marquee/answer.schema.json', import.meta.url)),
    'utf8',
  ),
) as object;
const validAnswer = new Ajv2020({ strict: false, validateFormats: false }).compile(ANSWER);
const scratch = mkdtempSync(join(tmpdir(), 'cast-gate-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const notes = (words: string, version = 1) =>
  role({
    id: 'notes',
    version,
    told: [
      identity('You write release notes.'),
      protocol(words),
      task.run((input: { change: string }) => input.change),
    ],
    examples: [{ name: 'one change', input: { change: '- Faster board' } }],
  });

describe('what each agent is told, on the base and the head', () => {
  it('finds a role added, removed, changed in its words, and changed elsewhere', () => {
    const base: Told[] = [
      toldOf(notes('Group them.') as never, 'roles/notes.ts'),
      toldOf(role({ id: 'gone', version: 1, told: [identity('Bye.')] }) as never, 'roles/gone.ts'),
    ];
    const head: Told[] = [
      toldOf(notes('Group them by kind.', 2) as never, 'roles/notes.ts'),
      toldOf(role({ id: 'fresh', version: 1, told: [identity('Hi.')] }) as never, 'roles/fresh.ts'),
    ];
    const changes = changesOf(head, base);
    expect(changes.map((change) => [change.id, change.kind])).toEqual([
      ['fresh', 'added'],
      ['gone', 'removed'],
      ['notes', 'changed'],
    ]);
    const changed = changes.find((change) => change.id === 'notes')!;
    expect(changed.from!.version).toBe(1);
    expect(changed.to!.version).toBe(2);
    expect(changed.examples).toEqual([
      {
        name: 'one change',
        diff: '  …\n  \n- Group them.\n+ Group them by kind.\n  \n  …',
      },
    ]);
    expect(changesOf(head, head)).toEqual([]);
  });

  it('says when only the tools, contract, defaults or native options changed', () => {
    const before = toldOf(notes('Same.') as never, 'roles/notes.ts');
    const after = { ...before, hash: 'f'.repeat(64) };
    expect(changesOf([after], [before])).toEqual([
      expect.objectContaining({ id: 'notes', kind: 'changed', examples: [] }),
    ]);
  });
});

describe('the gate answer', () => {
  const project = { root: scratch } as unknown as Project;
  const checked = (made: ReturnType<typeof notes>[]) =>
    checkRoles(
      made.map((each) => ({ role: each as never, file: `roles/${each.id}.ts` })),
      {},
    );

  it('is one answer Marquee reads, with each finding on its role file and each change as a notice', () => {
    const lost = role({
      id: 'lost',
      version: 1,
      told: [identity('Call ship_it.'), task.run((input: { x: string }) => input.x)],
      examples: [{ name: 'x', input: { x: 'y' } }],
    });
    const shipper = role({
      id: 'shipper',
      version: 1,
      told: [identity('I ship.')],
      tools: [{ name: 'ship_it', description: 'Ships.', inputSchema: { type: 'object' } }],
    });
    const result = checkRoles(
      [lost, shipper].map((each) => ({ role: each as never, file: `roles/${each.id}.ts` })),
      {},
    );
    const changes = changesOf(
      [toldOf(notes('New words.', 2) as never, 'roles/notes.ts')],
      [toldOf(notes('Old words.') as never, 'roles/notes.ts')],
    );
    const answer = gateAnswer(project, result, changes);
    expect(validAnswer(answer), JSON.stringify(validAnswer.errors)).toBe(true);
    expect(answer.ok).toBe(false);
    expect(answer.summary).toBe('1 role changed what its agent is told; 1 error, no warning');
    expect(answer.annotations).toEqual([
      expect.objectContaining({
        file: 'roles/lost.ts',
        level: 'error',
        title: 'undeclared-tool',
        id: 'undeclared-tool:lost:ship_it',
      }),
      expect.objectContaining({
        file: 'roles/notes.ts',
        level: 'notice',
        title: 'told-changed',
        id: 'told-changed:notes',
      }),
    ]);
    expect(answer.details).toContain('| `notes` | 1 → 2 | 1 example |');
    expect(answer.details).toContain('```diff\n  …\n  \n- Old words.\n+ New words.');
    expect(answer.tool.name).toBe('cast');
  });

  it('passes a clean project in one line, with no details to show', () => {
    const answer = gateAnswer(project, checked([notes('Clean.')]), null);
    expect(validAnswer(answer)).toBe(true);
    expect(answer).toMatchObject({ ok: true, summary: '1 role checked: no error, no warning' });
    expect(answer.details).toBeUndefined();
    expect(answer.annotations).toBeUndefined();
  });

  it('keeps the details under 10,000 characters, says how many diffs it left out, and closes every fence', () => {
    const many = Array.from({ length: 40 }, (_, i) => i);
    const base = many
      .map((i) => toldOf(notes(`Old ${'words '.repeat(60)}${i}`) as never, `roles/notes-${i}.ts`))
      .map((told, i) => ({ ...told, id: `notes-${i}` }));
    const head = many
      .map((i) => toldOf(notes(`New ${'words '.repeat(60)}${i}`, 2) as never, `roles/notes-${i}.ts`))
      .map((told, i) => ({ ...told, id: `notes-${i}` }));
    const answer = gateAnswer(project, checked([]), changesOf(head, base));
    expect(validAnswer(answer)).toBe(true);
    expect(answer.details!.length).toBeLessThanOrEqual(10_000);
    expect(answer.details).toMatch(/more diffs don’t fit here/);
    expect((answer.details!.match(/```/g) ?? []).length % 2).toBe(0);
  });
});

describe('rolecast check --gate', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  const roleFile = (words: string, version: number) =>
    [
      `import { identity, protocol, role, task } from ${JSON.stringify(SOURCE)};`,
      `export const notes = role({ id: 'notes', version: ${version}, told: [identity('You write release notes.'), protocol(${JSON.stringify(words)}), task.run((input: { change: string }) => input.change)], examples: [{ name: 'one change', input: { change: '- Faster board' } }] });`,
      '',
    ].join('\n');

  it('answers with what each agent is told on the base and the head, and leaves nothing behind', async () => {
    const project = join(scratch, 'repository');
    mkdirSync(join(project, 'roles'), { recursive: true });
    writeFileSync(join(project, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
    writeFileSync(join(project, 'roles', 'notes.ts'), roleFile('Group them.', 1));
    git(project, 'init', '-q');
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'base');
    writeFileSync(join(project, 'roles', 'notes.ts'), roleFile('Group them by kind.', 2));
    const said = await command(['check', '--gate', '--since', 'HEAD'], { cwd: project });
    expect(said.code).toBe(0);
    expect(said.err).toBe('');
    const answer = JSON.parse(said.out) as { ok: boolean; summary: string; details: string };
    expect(validAnswer(answer), JSON.stringify(validAnswer.errors)).toBe(true);
    expect(answer.summary).toBe('1 role changed what its agent is told; no error, no warning');
    expect(answer.details).toContain('- Group them.\n+ Group them by kind.');
    expect(existsSync(join(project, '.rolecast'))).toBe(false);
    expect(git(project, 'worktree', 'list').trim().split('\n')).toHaveLength(1);
    const plain = await command(['check', '--gate'], { cwd: project });
    expect(JSON.parse(plain.out)).toMatchObject({
      ok: true,
      summary: '1 role checked: no error, no warning',
    });
  });

  it('refuses --gate with --json or --lock, --since without --gate, and a base git has no commit for', async () => {
    const project = join(scratch, 'repository');
    expect(await command(['check', '--gate', '--json'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('takes `--since`, and no `--lock` or `--json`'),
    });
    expect(await command(['check', '--since', 'HEAD'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('`--since` goes with `--gate`'),
    });
    expect(await command(['check', '--gate', '--since', 'no-such-ref'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('no such commit'),
    });
  });
});
