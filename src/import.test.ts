import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { command } from './command.ts';
import { planOf, toldText, type Capture, type Plan } from './import.ts';
import { identity, protocol, role, task } from './role.ts';
import { schemaValidator } from './schema.ts';

const SOURCE = fileURLToPath(new URL('./index.ts', import.meta.url));
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-import-')));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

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
      end: '',
      fields: [],
      inputs: [{}],
    });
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
      `export * from ${JSON.stringify(SOURCE)};\n`,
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
  });
});
