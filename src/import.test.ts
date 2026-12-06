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
import { afterAll, describe, expect, it } from 'vitest';
import { command } from './command.ts';
import { exportName, planOf, quoted, sourceOf, toldText, type Capture, type Plan } from './import.ts';
import { identity, protocol, role, task } from './role.ts';
import { schemaValidator } from './schema.ts';

const SOURCE = fileURLToPath(new URL('./index.ts', import.meta.url));
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-import-')));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

const captured = (texts: Record<string, string>): Capture[] =>
  Object.entries(texts).map(([name, text]) => ({ name, file: `${name}.txt`, text }));

const roleOf = (plan: Plan, captures: readonly Capture[]) =>
  role({
    id: 'imported',
    version: 1,
    told: plan.told.map((item, at) =>
      item.kind === 'run'
        ? task.run((input: Record<string, string | null>) => input[item.field] ?? null)
        : at === 0
          ? identity(item.text)
          : protocol(item.text),
    ),
    join: plan.join,
    end: plan.end,
    examples:
      plan.fields.length === 0
        ? []
        : captures.map((capture, i) => ({ name: capture.name, input: plan.inputs[i]! })),
  });

describe('the paragraphs of the captures', () => {
  it('keeps the paragraphs every capture holds as fixed sections, and the rest per run', () => {
    const captures = captured({
      one: 'You write notes.\n\n# The changes\n\n- A fix\n\nBe brief.\n',
      two: 'You write notes.\n\nThe reader is new.\n\n# The changes\n\n- A\n- B\n\nBe brief.\n',
    });
    const plan = planOf(captures);
    expect(plan.told).toEqual([
      { kind: 'fixed', text: 'You write notes.' },
      { kind: 'run', field: 'text1' },
      { kind: 'fixed', text: '# The changes' },
      { kind: 'run', field: 'text2' },
      { kind: 'fixed', text: 'Be brief.' },
    ]);
    expect(plan.end).toBe('\n');
    expect(plan.inputs).toEqual([
      { text1: null, text2: '- A fix' },
      { text1: 'The reader is new.', text2: '- A\n- B' },
    ]);
    const made = roleOf(plan, captures);
    captures.forEach((capture, i) => expect(toldText(made, plan.inputs[i]!)).toBe(capture.text));
  });

  it('makes a single capture all fixed, with no input and no example', () => {
    const plan = planOf(captured({ only: 'One.\n\nTwo.' }));
    expect(plan).toEqual({
      told: [
        { kind: 'fixed', text: 'One.' },
        { kind: 'fixed', text: 'Two.' },
      ],
      join: '\n\n',
      end: '',
      fields: [],
      inputs: [{}],
    });
  });

  it('anchors no blank paragraph, splits CRLF captures at their own blank lines, and lines up long captures fast', () => {
    const blank = planOf(captured({ a: 'X\n\n\n\nY', b: 'Z\n\n\n\nW' }));
    expect(blank.told.filter((item) => item.kind === 'fixed')).toEqual([]);
    expect(planOf(captured({ a: 'A\n\n\n\nB\n\nx\n', b: 'A\n\n\n\nB\n\ny\n' })).told).toEqual([
      { kind: 'fixed', text: 'A' },
      { kind: 'fixed', text: '' },
      { kind: 'fixed', text: 'B' },
      { kind: 'run', field: 'text1' },
    ]);
    expect(planOf(captured({ only: 'A\n\n\n\nB\n' })).fields).toEqual([]);
    const mixed = planOf(captured({ a: 'Head.\r\n\r\nA\r\n', b: 'Head.\r\n\r\nB\r\n', c: 'Head.' }));
    expect(mixed).toMatchObject({
      join: '\r\n\r\n',
      told: [{ kind: 'fixed', text: 'Head.' }, { kind: 'run' }],
    });
    const crlf = captured({ a: 'Same.\r\n\r\nA\r\n', b: 'Same.\r\n\r\nB\r\n' });
    const split = planOf(crlf);
    expect(split).toMatchObject({ join: '\r\n\r\n', end: '\r\n' });
    expect(split.told[0]).toEqual({ kind: 'fixed', text: 'Same.' });
    const made = roleOf(split, crlf);
    crlf.forEach((capture, i) => expect(toldText(made, split.inputs[i]!)).toBe(capture.text));
    const started = Date.now();
    const long = captured({ a: `A${'\n'.repeat(200_000)}B\n`, b: `A${'\n'.repeat(200_000)}C\n` });
    const plan = planOf(long);
    expect(Date.now() - started).toBeLessThan(5000);
    long.forEach((capture, i) => expect(toldText(roleOf(plan, long), plan.inputs[i]!)).toBe(capture.text));
    const many = (word: string) =>
      Array.from({ length: 1000 }, (_, i) => (i % 2 === 0 ? `Shared ${i}.` : `${word} ${i}.`)).join('\n\n');
    expect(() => planOf(captured({ a: many('A'), b: many('B') }))).not.toThrow();
    const apart = (word: string) => Array.from({ length: 2100 }, (_, i) => `${word} ${i}.`).join('\n\n');
    expect(() => planOf(captured({ a: `Top.\n\n${apart('A')}`, b: `Top.\n\n${apart('B')}` }))).toThrow(
      'two captures differ in 2100 and 2100 paragraphs: too many to line up',
    );
  });

  it('names the role so it loads, makes its first fixed section the identity, and writes no unseen character', () => {
    expect(exportName('default')).toBe('defaultRole');
    expect(exportName('task')).toBe('taskRole');
    expect(exportName('release-notes')).toBe('releaseNotes');
    expect(quoted('a\u2028b\ufeff')).toBe("'a\\u2028b\\ufeff'");
    const captures = captured({ a: 'X\n\nShared.\n', b: 'Y\n\nShared.\n' });
    const source = sourceOf('new', planOf(captures), captures, '@kurvball/cast');
    expect(source).toContain('export const newRole = role({');
    expect(source).toContain("identity('Shared.'),");
    expect(source).not.toContain('protocol');
  });

  it('tells every capture byte for byte, whatever its paragraphs, blank ones and line ends', () => {
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed;
    };
    const pieces = [
      'Fixed.',
      'Shared.',
      '',
      '\n',
      'A\r\nB',
      '# Head',
      '- item',
      '  indented',
      '\t',
      'x\n\n\ny',
    ];
    for (let trial = 0; trial < 200; trial += 1) {
      const texts: Record<string, string> = {};
      const count = 1 + (next() % 4);
      for (let c = 0; c < count; c += 1) {
        const length = 1 + (next() % 7);
        const paragraphs = Array.from({ length }, () => pieces[next() % pieces.length]!);
        const text = `${paragraphs.join('\n\n')}${'\n'.repeat(next() % 3)}`;
        texts[`c${c}`] = text.replace(/\n+$/, '') === '' ? `Words.${text}` : text;
      }
      const captures = captured(texts);
      const plan = planOf(captures);
      const made = roleOf(plan, captures);
      captures.forEach((capture, i) =>
        expect(toldText(made, plan.inputs[i]!), JSON.stringify(texts)).toBe(capture.text),
      );
    }
  });
});

describe('rolecast import', () => {
  const project = (name: string, config = "export default { roles: ['roles/*.ts'] };\n") => {
    const root = join(scratch, name);
    mkdirSync(join(root, 'captures'), { recursive: true });
    mkdirSync(join(root, 'node_modules', '@kurvball', 'cast'), { recursive: true });
    writeFileSync(
      join(root, 'node_modules', '@kurvball', 'cast', 'package.json'),
      JSON.stringify({ name: '@kurvball/cast', type: 'module', exports: './index.js' }),
    );
    writeFileSync(
      join(root, 'node_modules', '@kurvball', 'cast', 'index.js'),
      `export * from ${JSON.stringify(pathToFileURL(SOURCE).href)};\n`,
    );
    writeFileSync(join(root, 'cast.config.mjs'), config);
    writeFileSync(join(root, 'captures', 'one-fix.txt'), 'You write notes.\n\n- A fix\n\nBe brief.\n');
    writeFileSync(join(root, 'captures', 'two-features.txt'), 'You write notes.\n\n- A\n- B\n\nBe brief.\n');
    return root;
  };

  it('writes a role that tells each capture byte for byte, which the other commands then read', async () => {
    const root = project('fresh');
    const said = await command(
      ['import', 'notes', 'captures/one-fix.txt', 'captures/two-features.txt', '--json'],
      { cwd: root },
    );
    expect(said).toMatchObject({ code: 0, err: '' });
    const answer = JSON.parse(said.out) as Record<string, unknown>;
    expect(schemaValidator('import')(answer)).toBe(true);
    expect(answer).toMatchObject({
      ok: true,
      file: 'roles/notes.ts',
      inConfig: true,
      sections: { fixed: 2, run: 1 },
      examples: [
        { name: 'one-fix', capture: 'captures/one-fix.txt', bytes: 37, same: true },
        { name: 'two-features', capture: 'captures/two-features.txt', bytes: 37, same: true },
      ],
    });
    expect(readFileSync(join(root, 'roles', 'notes.ts'), 'utf8')).toContain(
      "import { identity, protocol, role, task } from '@kurvball/cast';",
    );
    const rendered = await command(
      ['render', 'notes', '--target', 'claude-code', '--example', 'two-features'],
      {
        cwd: root,
      },
    );
    expect(rendered).toMatchObject({ code: 0, out: 'You write notes.\n\n- A\n- B\n\nBe brief.\n' });
    expect((await command(['check'], { cwd: root })).code).toBe(0);
    const human = await command(['import', 'brief', 'captures/one-fix.txt', '--out', 'elsewhere/brief.ts'], {
      cwd: root,
    });
    expect(human.code).toBe(0);
    expect(human.out).toContain('Wrote elsewhere/brief.ts: the role brief, version 1, 3 fixed sections');
    expect(human.out).toContain("The config's roles don't include elsewhere/brief.ts");
  });

  it('reads a skill file, Cast’s own, into a role that renders it back byte for byte as a skill', async () => {
    const root = project('skills');
    const own = readFileSync(fileURLToPath(new URL('../skill/cast/SKILL.md', import.meta.url)), 'utf8');
    writeFileSync(join(root, 'captures', 'SKILL.md'), own);
    const said = await command(['import', 'cast-skill', 'captures/SKILL.md', '--json'], { cwd: root });
    expect(said.code).toBe(0);
    expect(JSON.parse(said.out)).toMatchObject({ ok: true, skill: true, sections: { run: 0 } });
    expect(readFileSync(join(root, 'roles', 'cast-skill.ts'), 'utf8')).toContain("      name: 'cast',");
    const rendered = await command(['render', 'cast-skill', '--target', 'skill'], { cwd: root });
    expect(rendered).toMatchObject({ code: 0, out: own });
    const head = '---\nname: notes\ndescription: Use for notes.\n---\n\n';
    writeFileSync(join(root, 'captures', 'short.md'), `${head}# Notes\n\nShort.\n`);
    writeFileSync(join(root, 'captures', 'long.md'), `${head}# Notes\n\nLong, longer.\n`);
    const two = await command(['import', 'notes', 'captures/short.md', 'captures/long.md'], { cwd: root });
    expect(two.out).toContain('rolecast render notes --target skill gives each back');
    const back = await command(['render', 'notes', '--target', 'skill', '--example', 'long'], { cwd: root });
    expect(back.out).toBe(`${head}# Notes\n\nLong, longer.\n`);
    writeFileSync(join(root, 'captures', 'other.md'), '---\nname: notes\nlicense: MIT\n---\n\nBody.\n');
    const plain = await command(['import', 'other', 'captures/other.md', '--json'], { cwd: root });
    expect(JSON.parse(plain.out)).toMatchObject({ ok: true, skill: false });
    writeFileSync(
      join(root, 'captures', 'broken.md'),
      '---\nname: broken\ndescription: "line one\\nline two"\n---\n\nBody.\n',
    );
    const kept = await command(['import', 'broken', 'captures/broken.md'], { cwd: root });
    expect(kept.code).toBe(0);
    expect(kept.out).toContain("open with --- and aren't read as skill files");
    writeFileSync(
      join(root, 'captures', 'marked.md'),
      '\ufeff---\nname: marked\ndescription: Use.\n---\n\nBody.\n',
    );
    const marked = await command(['import', 'marked', 'captures/marked.md'], { cwd: root });
    expect(marked.out).toContain("aren't read as skill files");
  });

  it('refuses a bad id, no capture, a file already there, a taken id, two captures of one name, and text that is not UTF-8', async () => {
    const root = project('refusals');
    const refused = async (args: string[], says: string) =>
      expect(await command(['import', ...args], { cwd: root })).toMatchObject({
        code: 2,
        err: expect.stringContaining(says),
      });
    await refused(['Notes', 'captures/one-fix.txt'], "can't be a role's id");
    await refused(['notes'], 'Name the new role and give what its agent was told');
    expect((await command(['import', 'notes', 'captures/one-fix.txt'], { cwd: root })).code).toBe(0);
    await refused(['notes', 'captures/one-fix.txt'], 'is already there');
    await refused(
      ['notes', 'captures/one-fix.txt', '--out', 'roles/again.ts'],
      'A role already has the id "notes"',
    );
    mkdirSync(join(root, 'more'));
    writeFileSync(join(root, 'more', 'one-fix.md'), 'Other words.\n');
    await refused(['other', 'captures/one-fix.txt', 'more/one-fix.md'], 'Two captures are named "one-fix"');
    writeFileSync(join(root, 'captures', 'latin1.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    await refused(['other', 'captures/latin1.txt'], "isn't UTF-8 text");
    writeFileSync(join(root, 'captures', 'empty.txt'), '\n\n');
    await refused(['other', 'captures/empty.txt'], 'holds no text');
    await refused(['other', 'captures/nowhere.txt'], "couldn't read the capture captures/nowhere.txt");
    await refused(
      ['other', 'captures/one-fix.txt', '--out', 'cast.config.mjs/x.ts'],
      "couldn't make the folder",
    );
    await refused(
      ['other', 'captures/one-fix.txt', 'captures/two-features.txt', '--from', 'nowhere-cast'],
      "couldn't load the role from it, so it removed the file",
    );
    expect(existsSync(join(root, 'roles', 'other.ts'))).toBe(false);
    await refused(
      ['other', 'captures/one-fix.txt', '--from', 'nowhere-cast', '--out', 'new/deep/other.ts'],
      'so it removed the file',
    );
    expect(existsSync(join(root, 'new'))).toBe(false);
    writeFileSync(join(root, 'captures', '.txt'), 'Unnamed.\n');
    const kept = await command(['import', 'default', 'captures/.txt', 'captures/one-fix.txt', '--json'], {
      cwd: root,
    });
    expect(kept.code).toBe(0);
    expect(JSON.parse(kept.out)).toMatchObject({
      ok: true,
      examples: [{ name: '.txt' }, { name: 'one-fix' }],
    });
    expect(readFileSync(join(root, 'roles', 'default.ts'), 'utf8')).toContain('export const defaultRole');
  });
});
