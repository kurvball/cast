import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, describe, expect, it } from 'vitest';
import { checkRoles } from './check.ts';
import { command } from './command.ts';
import type { Project } from './config.ts';
import { gateAnswer } from './gate-answer.ts';
import { changesOf, lineDiff, toldOf, type Told } from './gate.ts';
import { identity, protocol, role, task, tool } from './role.ts';

const SOURCE = fileURLToPath(new URL('./index.ts', import.meta.url));
const ANSWER = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../test/fixtures/gate-answer/answer.schema.json', import.meta.url)),
    'utf8',
  ),
) as object;
const validAnswer = new Ajv2020({ strict: false, validateFormats: false }).compile(ANSWER);
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-gate-')));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

const notes = (words: string, version = 1, id = 'notes') =>
  role({
    id,
    version,
    told: [
      identity('You write release notes.'),
      protocol(words),
      task.run((input: { change: string }) => input.change),
    ],
    examples: [{ name: 'one change', input: { change: '- Faster board' } }],
  }) as never;

describe('what each agent is told, on the base and the head', () => {
  it('finds a role added, removed, changed in its words, and changed elsewhere', () => {
    const base: Told[] = [
      toldOf(notes('Group them.'), 'roles/notes.ts'),
      toldOf(role({ id: 'gone', version: 1, told: [identity('Bye.')] }) as never, 'roles/gone.ts'),
    ];
    const head: Told[] = [
      toldOf(notes('Group them by kind.', 2), 'roles/notes.ts'),
      toldOf(role({ id: 'fresh', version: 1, told: [identity('Hi.')] }) as never, 'roles/fresh.ts'),
    ];
    const changes = changesOf(head, base);
    expect(changes.map((change) => [change.id, change.kind])).toEqual([
      ['fresh', 'added'],
      ['gone', 'removed'],
      ['notes', 'changed'],
    ]);
    const changed = changes.find((change) => change.id === 'notes')!;
    expect([changed.from!.version, changed.to!.version]).toEqual([1, 2]);
    expect(changed.examples.map((example) => example.name)).toEqual(['one change']);
    expect(changesOf(head, head)).toEqual([]);
    const before = toldOf(notes('Same.'), 'roles/notes.ts');
    expect(changesOf([{ ...before, hash: 'f'.repeat(64) }], [before])).toEqual([
      expect.objectContaining({ id: 'notes', kind: 'changed', examples: [] }),
    ]);
  });

  it('diffs the lines that changed, with a line around each, and stays fast on long texts', () => {
    expect(lineDiff('a\nb\nc\nd\ne', 'a\nb\nC\nd\ne')).toBe('  …\n  b\n- c\n+ C\n  d\n  …');
    expect(lineDiff('one', 'two')).toBe('- one\n+ two');
    const long = Array.from({ length: 12_000 }, (_, i) => `line ${i}`);
    const started = Date.now();
    const changed = [...long];
    changed[6000] = 'changed';
    expect(lineDiff(long.join('\n'), changed.join('\n'))).toBe(
      '  …\n  line 5999\n- line 6000\n+ changed\n  line 6001\n  …',
    );
    const shuffled = long.map((line, i) => (i % 2 === 0 ? `${line} moved` : line));
    expect(lineDiff(long.join('\n'), shuffled.join('\n')).length).toBeGreaterThan(0);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('the gate answer', () => {
  const project = { root: scratch } as unknown as Project;
  const checked = (made: never[]) =>
    checkRoles(
      made.map((each) => ({ role: each, file: `roles/${(each as { id: string }).id}.ts` })),
      {},
    );

  it('is one answer the family report reads, with each finding on its role file and each change as a notice', () => {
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
      tools: [tool({ name: 'ship_it', description: 'Ships.', inputSchema: { type: 'object' } })],
    });
    const result = checkRoles(
      [lost, shipper].map((each) => ({ role: each as never, file: `roles/${each.id}.ts` })),
      {},
    );
    const changes = changesOf(
      [toldOf(notes('New words.', 2), 'roles/notes.ts')],
      [toldOf(notes('Old words.'), 'roles/notes.ts')],
    );
    const answer = gateAnswer(project, result, changes);
    expect(validAnswer(answer), JSON.stringify(validAnswer.errors)).toBe(true);
    expect(answer.ok).toBe(false);
    expect(answer.summary).toBe('What agents are told: 1 role changed; 1 error, no warning');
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
    expect(answer.details).toContain('| `notes` | 1 → 2 | example "one change" |');
    expect(answer.details).toContain('- Old words.\n+ New words.');
    expect(answer.tool.name).toBe('cast');
  });

  it('counts roles added and removed apart from those changed, and passes a clean project in one line', () => {
    const changes = changesOf(
      [toldOf(notes('A.', 2), 'roles/notes.ts'), toldOf(notes('B.', 1, 'fresh'), 'roles/fresh.ts')],
      [toldOf(notes('Z.'), 'roles/notes.ts'), toldOf(notes('C.', 1, 'gone'), 'roles/gone.ts')],
    );
    expect(gateAnswer(project, checked([]), changes).summary).toBe(
      'What agents are told: 1 role changed, 1 added, 1 removed; no error, no warning',
    );
    const clean = gateAnswer(project, checked([notes('Clean.')]), null);
    expect(clean).toMatchObject({ ok: true, summary: '1 role checked: no error, no warning' });
    expect(clean.details).toBeUndefined();
    expect(clean.annotations).toBeUndefined();
    expect(gateAnswer(project, checked([]), []).summary).toBe(
      'No role changed what its agent is told; no error, no warning',
    );
  });

  it('fails a change no changeset announces, a line it can’t read, and says where each announced one is', () => {
    const changes = changesOf(
      [toldOf(notes('A.', 2), 'roles/notes.ts'), toldOf(notes('B.', 1, 'fresh'), 'roles/fresh.ts')],
      [toldOf(notes('Z.'), 'roles/notes.ts'), toldOf(notes('C.', 1, 'gone'), 'roles/gone.ts')],
    );
    const said = { role: 'notes', why: 'Shorter.', file: '.changeset/kind.md', line: 7 };
    const announcements = {
      changesets: ['.changeset/kind.md'],
      announced: [said, { ...said, role: 'typo', line: 8 }, { ...said, role: 'typo', line: 10 }],
      unreadable: [
        { file: '.changeset/kind.md', line: 9, text: 'words', says: 'Cast can’t read “words”.' },
        { file: '.changeset/kind.md', line: 12, text: 'words', says: 'Cast can’t read “words”.' },
      ],
    };
    const answer = gateAnswer(project, checked([]), changes, announcements);
    expect(validAnswer(answer), JSON.stringify(validAnswer.errors)).toBe(true);
    expect(answer.ok).toBe(false);
    expect(answer.summary).toBe(
      'What agents are told: 1 role changed, 1 added, 1 removed, 2 not announced; 3 errors, no warning',
    );
    expect(answer.annotations).toEqual([
      expect.objectContaining({ file: 'roles/fresh.ts', level: 'error', id: 'unannounced:fresh' }),
      expect.objectContaining({ file: 'roles/gone.ts', level: 'error', id: 'unannounced:gone' }),
      expect.objectContaining({
        file: '.changeset/kind.md',
        line: 9,
        level: 'error',
        title: 'announce-unreadable',
        id: 'announce-unreadable:.changeset/kind.md:words',
      }),
      expect.objectContaining({
        file: 'roles/notes.ts',
        level: 'notice',
        message: expect.stringContaining('Announced in .changeset/kind.md.'),
      }),
      expect.objectContaining({
        file: '.changeset/kind.md',
        line: 8,
        level: 'notice',
        title: 'announce-unknown',
        id: 'announce-unknown:.changeset/kind.md:typo',
      }),
    ]);
    expect(answer.details).toContain('| `notes` | 1 → 2 | example "one change" | `.changeset/kind.md` |');
    expect(answer.details).toContain('| `fresh` | new, 1 | added | **no** |');
    expect(answer.details).toContain('such as `cast: fresh`');
    expect(answer.details).toContain('- `.changeset/kind.md`, line 9: Cast can’t read “words”.');
    const fine = gateAnswer(project, checked([]), changes.slice(2), { ...announcements, unreadable: [] });
    expect(fine).toMatchObject({
      ok: true,
      summary: 'What agents are told: 1 role changed; no error, no warning',
    });
    expect(gateAnswer(project, checked([]), changes)).toMatchObject({
      ok: true,
      summary: 'What agents are told: 1 role changed, 1 added, 1 removed; no error, no warning',
    });
  });

  it('keeps the details under 10,000 characters however many findings and diffs, and says what it left out', () => {
    const warned = Array.from({ length: 150 }, (_, i) =>
      role({
        id: `warned-${i}`,
        version: 1,
        told: [task.run((input: { x: string }) => input.x), identity('Fixed after per-run.')],
        examples: [{ name: 'x', input: { x: 'y' } }],
      }),
    );
    const many = Array.from({ length: 40 }, (_, i) => i);
    const base = many.map((i) => ({
      ...toldOf(notes(`Old ${'words '.repeat(60)}${i}`), `roles/notes-${i}.ts`),
      id: `notes-${i}`,
    }));
    const head = many.map((i) => ({
      ...toldOf(notes(`New ${'words '.repeat(60)}${i}`, 2), `roles/notes-${i}.ts`),
      id: `notes-${i}`,
    }));
    const answer = gateAnswer(project, checked(warned as never[]), changesOf(head, base));
    expect(validAnswer(answer), JSON.stringify(validAnswer.errors)).toBe(true);
    expect(answer.details!.length).toBeLessThanOrEqual(10_000);
    expect(answer.details).toMatch(/more didn’t fit here/);
    expect((answer.details!.match(/```/g) ?? []).length % 2).toBe(0);
    const ids = answer.annotations!.map((annotation) => annotation.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('shows the diffs that fit after one too long to, and writes no mention or strikethrough', () => {
    const big = (words: string, id: string, version = 1) =>
      role({
        id,
        version,
        told: [identity('Hi.'), task.run((input: { x: string }) => input.x)],
        examples: [{ name: 'x', input: { x: words } }],
      }) as never;
    const huge = Array.from({ length: 900 }, (_, i) => `line ${i}`).join('\n');
    const changes = changesOf(
      [
        toldOf(big(huge.replaceAll('line', 'row'), 'a-big', 2), 'roles/a.ts'),
        toldOf(big('after', 'b-small', 2), 'roles/b.ts'),
        toldOf(big('after', 'c-small', 2), 'roles/c.ts'),
      ],
      [
        toldOf(big(huge, 'a-big'), 'roles/a.ts'),
        toldOf(big('before', 'b-small'), 'roles/b.ts'),
        toldOf(big('before', 'c-small'), 'roles/c.ts'),
      ],
    );
    const answer = gateAnswer(project, checked([]), changes);
    expect(answer.details).toContain('**`b-small`, example "x"**');
    expect(answer.details).toContain('**`c-small`, example "x"**');
    expect(answer.details).toMatch(/1 diff more didn’t fit here/);
    const mention = role({
      id: 'mention',
      version: 1,
      told: [identity('Hi.'), task.run((input: { x: string }) => input.x)],
      examples: [{ name: 'ask @octocat ~~now~~', input: { x: 'a' } }],
    }) as never;
    const was = toldOf(mention, 'roles/mention.ts');
    const now = { ...was, hash: 'd'.repeat(64), examples: new Map([['ask @octocat ~~now~~', 'b']]) };
    const escaped = gateAnswer(project, checked([]), changesOf([now], [was])).details!;
    expect(escaped).not.toContain('@octocat');
    expect(escaped).not.toContain('~~now');
  });

  it('writes names as text, never as Markdown, and leaves out a file outside the repository', () => {
    const odd = role({
      id: 'odd',
      version: 1,
      told: [identity('Hi.'), task.run((input: { x: string }) => input.x)],
      examples: [{ name: 'one\n# Big <b>x</b> | y', input: { x: 'a' } }],
    }) as never;
    const was = toldOf(odd, 'roles/odd.ts');
    const now = { ...was, hash: 'e'.repeat(64), examples: new Map([['one\n# Big <b>x</b> | y', 'b']]) };
    const answer = gateAnswer(project, checked([]), changesOf([now], [was]));
    expect(answer.details).not.toMatch(/^#\s/m);
    expect(answer.details).not.toContain('<b>');
    expect(answer.details).toContain('\\<b\\>');
    const far = role({ id: 'far', version: 1, told: [identity('Call ship_it.')] }) as never;
    const outside = gateAnswer(
      project,
      checkRoles([{ role: far, file: '../far.ts' }], {}, { tools: ['ship_it'] }),
      null,
    );
    expect(outside.ok).toBe(false);
    expect(outside.annotations).toBeUndefined();
  });
});

describe('rolecast check --gate', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args],
      {
        cwd,
        encoding: 'utf8',
      },
    );
  const roleFile = (id: string, words: string, version: number) =>
    [
      "import { identity, protocol, role, task } from '@kurvball/cast';",
      `export const r = role({ id: '${id}', version: ${version}, told: [identity('You write release notes.'), protocol(${JSON.stringify(words)}), task.run((input: { change: string }) => input.change)], examples: [{ name: 'one change', input: { change: '- Faster board' } }] });`,
      '',
    ].join('\n');
  const repository = (name: string, folder = '') => {
    const top = join(scratch, name);
    const project = join(top, folder);
    mkdirSync(join(project, 'roles'), { recursive: true });
    mkdirSync(join(top, 'node_modules', '@kurvball', 'cast'), { recursive: true });
    writeFileSync(
      join(top, 'node_modules', '@kurvball', 'cast', 'package.json'),
      JSON.stringify({ name: '@kurvball/cast', type: 'module', exports: './index.js' }),
    );
    writeFileSync(
      join(top, 'node_modules', '@kurvball', 'cast', 'index.js'),
      `export * from ${JSON.stringify(pathToFileURL(SOURCE).href)};\n`,
    );
    writeFileSync(join(top, '.gitignore'), 'node_modules\n');
    writeFileSync(join(project, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
    writeFileSync(join(project, 'roles', 'notes.ts'), roleFile('notes', 'Group them.', 1));
    git(top, 'init', '-q');
    git(top, 'add', '-A');
    git(top, 'commit', '-qm', 'base');
    return { top, project };
  };
  const answerOf = (said: { out: string }) =>
    JSON.parse(said.out) as {
      ok: boolean;
      summary: string;
      details: string;
      annotations?: { file: string; level: string; id: string }[];
    };

  it('compares with where the branch left the base, through the project’s own node_modules, and leaves nothing behind', async () => {
    const { top, project } = repository('subfolder', 'app');
    git(top, 'checkout', '-qb', 'change');
    writeFileSync(join(project, 'roles', 'notes.ts'), roleFile('notes', 'Group them by kind.', 2));
    git(top, 'commit', '-qam', 'change');
    git(top, 'checkout', '-q', 'main');
    writeFileSync(join(project, 'roles', 'other.ts'), roleFile('other', 'Another.', 1));
    git(top, 'add', '-A');
    git(top, 'commit', '-qm', 'main moves on');
    git(top, 'checkout', '-q', 'change');
    const said = await command(['check', '--gate', '--since', 'main'], { cwd: project });
    expect(said).toMatchObject({ code: 0, err: '' });
    const answer = answerOf(said);
    expect(validAnswer(answer), JSON.stringify(validAnswer.errors)).toBe(true);
    expect(answer.summary).toBe('What agents are told: 1 role changed; no error, no warning');
    expect(answer.details).toContain('- Group them.\n+ Group them by kind.');
    expect(answer.annotations).toEqual([
      expect.objectContaining({ file: 'app/roles/notes.ts', level: 'notice' }),
    ]);
    expect(existsSync(join(project, '.rolecast'))).toBe(false);
    expect(git(top, 'worktree', 'list').trim().split('\n')).toHaveLength(1);
  });

  it('with --announce-from changesets, fails a change no changeset it adds announces, reads one not committed yet, and not one the base had', async () => {
    const { top, project } = repository('announced');
    mkdirSync(join(top, '.changeset'));
    writeFileSync(join(top, '.changeset', 'config.json'), '{}\n');
    writeFileSync(
      join(top, '.changeset', 'café older.md'),
      '---\n---\n\nAn older change.\n\n```announce\ncast: notes\n```\n',
    );
    git(top, 'add', '-A');
    git(top, 'commit', '-qm', 'changesets');
    git(top, 'checkout', '-qb', 'change');
    writeFileSync(join(project, 'roles', 'notes.ts'), roleFile('notes', 'Group them by kind.', 2));
    git(top, 'commit', '-qam', 'change');
    const gate = ['check', '--gate', '--since', 'main', '--announce-from', 'changesets'];
    expect((await command(['check', '--gate', '--since', 'main'], { cwd: project })).code).toBe(0);
    const unannounced = await command(gate, { cwd: project });
    expect(unannounced.code).toBe(1);
    expect(answerOf(unannounced).annotations).toEqual([
      expect.objectContaining({ file: 'roles/notes.ts', level: 'error', id: 'unannounced:notes' }),
    ]);
    writeFileSync(
      join(top, '.changeset', 'kind.md'),
      "---\n'@acme/app': patch\n---\n\nThe notes are grouped by kind.\n\n```announce\ncast: notes\n```\n",
    );
    const announced = await command(gate, { cwd: project });
    expect(announced).toMatchObject({ code: 0, err: '' });
    expect(answerOf(announced).annotations).toEqual([
      expect.objectContaining({
        level: 'notice',
        message: expect.stringContaining('Announced in .changeset/kind.md.'),
      }),
    ]);
  });

  it('exits 1 on a check error, clears a checkout an earlier run left, and cleans up when the base fails to load', async () => {
    const { top, project } = repository('failing');
    writeFileSync(join(project, 'roles', 'notes.ts'), roleFile('notes', 'Call ship_it.', 2));
    writeFileSync(
      join(project, 'cast.config.mjs'),
      "export default { roles: ['roles/*.ts'], check: { tools: ['ship_it'] } };\n",
    );
    const stale = join(project, '.rolecast', 'base-999999999-1');
    git(top, 'worktree', 'add', '--detach', '--quiet', stale, 'HEAD');
    const failed = await command(['check', '--gate', '--since', 'HEAD'], { cwd: project });
    expect(failed.code).toBe(1);
    expect(answerOf(failed).ok).toBe(false);
    expect(existsSync(join(project, '.rolecast'))).toBe(false);
    expect(git(top, 'worktree', 'list').trim().split('\n')).toHaveLength(1);
    writeFileSync(join(project, 'roles', 'broken.ts'), 'throw new Error("no");\n');
    git(top, 'add', '-A');
    git(top, 'commit', '-qm', 'broken');
    rmSync(join(project, 'roles', 'broken.ts'));
    const broken = await command(['check', '--gate', '--since', 'HEAD'], { cwd: project });
    expect(broken.code).toBe(2);
    expect(existsSync(join(project, '.rolecast'))).toBe(false);
    expect(git(top, 'worktree', 'list').trim().split('\n')).toHaveLength(1);
  });

  it('refuses a base the branch shares no commit with, rather than compare with its tip', async () => {
    const { top, project } = repository('unrelated');
    git(top, 'checkout', '-q', '--orphan', 'elsewhere');
    git(top, 'commit', '-qm', 'unrelated');
    git(top, 'checkout', '-q', 'main');
    expect(await command(['check', '--gate', '--since', 'elsewhere'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('shares with "elsewhere"'),
    });
    expect(existsSync(join(project, '.rolecast'))).toBe(false);
  });

  it('refuses --gate with --json or --lock, --since without --gate, a ref git lacks, a ref that reads as an option, and announcements it can’t read from', async () => {
    const { project } = repository('refusals');
    expect(await command(['check', '--gate', '--json'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('takes `--since`, and no `--lock` or `--json`'),
    });
    expect(await command(['check', '--since', 'HEAD'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('`--since` and `--announce-from` go with `--gate`'),
    });
    expect(
      await command(['check', '--gate', '--since', 'HEAD', '--announce-from', 'rehearse'], { cwd: project }),
    ).toMatchObject({ code: 2, err: expect.stringContaining('takes changesets, not "rehearse"') });
    expect(
      await command(['check', '--gate', '--announce-from', 'changesets'], { cwd: project }),
    ).toMatchObject({ code: 2, err: expect.stringContaining('needs `--since`') });
    expect(
      await command(['check', '--gate', '--since', 'HEAD', '--announce-from', 'changesets'], {
        cwd: project,
      }),
    ).toMatchObject({ code: 2, err: expect.stringContaining('there is no such folder') });
    writeFileSync(join(project, '.changeset'), 'not a folder\n');
    expect(
      await command(['check', '--gate', '--since', 'HEAD', '--announce-from', 'changesets'], {
        cwd: project,
      }),
    ).toMatchObject({ code: 2, err: expect.stringContaining('there is no such folder') });
    expect(await command(['check', '--gate', '--since', 'no-such-ref'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('no such commit'),
    });
    expect(await command(['check', '--gate', '--since=--orphan'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('can\'t start with "-"'),
    });
  });
});
