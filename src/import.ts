import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { configAt, importModule, loadProject, roleFilesOf } from './config.ts';
import { CastError } from './errors.ts';
import { isRole, joined, writeTold, type Role, type SkillNative } from './role.ts';
import { frontmatterOf, renderSkill } from './targets/skill.ts';

export interface Capture {
  readonly name: string;
  readonly file: string;
  readonly text: string;
}

export type Planned =
  { readonly kind: 'fixed'; readonly text: string } | { readonly kind: 'run'; readonly field: string };

export interface Plan {
  readonly told: readonly Planned[];
  readonly join: string;
  readonly end: string;
  readonly fields: readonly string[];
  readonly inputs: readonly Readonly<Record<string, string | null>>[];
}

export interface Imported {
  readonly v: 1;
  readonly ok: boolean;
  readonly role: { readonly id: string; readonly version: number; readonly hash: string };
  readonly file: string;
  readonly inConfig: boolean;
  readonly skill: boolean;
  readonly sections: { readonly fixed: number; readonly run: number };
  readonly examples: readonly {
    readonly name: string;
    readonly capture: string;
    readonly bytes: number;
    readonly same: boolean;
  }[];
}

const CELLS_MOST = 4_000_000;
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const TAKEN = new Set([
  'arguments',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'eval',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'identity',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'package',
  'private',
  'protected',
  'protocol',
  'public',
  'return',
  'role',
  'static',
  'super',
  'switch',
  'task',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

const anchorable = (paragraph: string): boolean => paragraph.trim() !== '';

function shared(a: readonly string[], b: readonly string[]): string[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail += 1;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  if ((x.length + 1) * (y.length + 1) > CELLS_MOST)
    throw new CastError(
      'import',
      `Between the paragraphs they share at the start and at the end, two captures differ in ${x.length} and ${y.length} paragraphs: too many to line up. Import fewer or shorter captures.`,
    );
  const cols = y.length + 1;
  const longest = new Uint32Array((x.length + 1) * cols);
  const same = (i: number, j: number) => x[i] === y[j] && anchorable(x[i]!);
  for (let i = x.length - 1; i >= 0; i -= 1)
    for (let j = y.length - 1; j >= 0; j -= 1)
      longest[i * cols + j] = same(i, j)
        ? longest[(i + 1) * cols + j + 1]! + 1
        : Math.max(longest[(i + 1) * cols + j]!, longest[i * cols + j + 1]!);
  const middle: string[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (same(i, j)) {
      middle.push(x[i]!);
      i += 1;
      j += 1;
    } else if (longest[(i + 1) * cols + j]! >= longest[i * cols + j + 1]!) i += 1;
    else j += 1;
  }
  return [...a.slice(0, head), ...middle, ...a.slice(a.length - tail)].filter(anchorable);
}

function slicesOf(paragraphs: readonly string[], anchors: readonly string[]): string[][] {
  const slices: string[][] = [[]];
  let next = 0;
  for (const paragraph of paragraphs) {
    if (next < anchors.length && paragraph === anchors[next]) {
      next += 1;
      slices.push([]);
    } else slices.at(-1)!.push(paragraph);
  }
  return slices;
}

function trailing(text: string, line: string): number {
  let at = text.length;
  while (at >= line.length && text.startsWith(line, at - line.length)) at -= line.length;
  return (text.length - at) / line.length;
}

export function planOf(captures: readonly Capture[]): Plan {
  const crlf =
    captures.some((capture) => capture.text.includes('\r\n')) &&
    captures.every((capture) => !/(?:^|[^\r])\n/.test(capture.text));
  const line = crlf ? '\r\n' : '\n';
  const join = `${line}${line}`;
  const endLines = Math.min(...captures.map((capture) => trailing(capture.text, line)));
  const bodies = captures.map((capture) =>
    capture.text.slice(0, capture.text.length - endLines * line.length),
  );
  const paragraphs = bodies.map((body) => body.split(join));
  const anchors = paragraphs
    .slice(1)
    .reduce((kept, each) => shared(kept, each), paragraphs[0]!.filter(anchorable));
  const slices = paragraphs.map((each) => slicesOf(each, anchors));
  const told: Planned[] = [];
  const fields: string[] = [];
  const inputs: Record<string, string | null>[] = captures.map(() => ({}));
  for (let at = 0; at <= anchors.length; at += 1) {
    const texts = slices.map((each) => (each[at]!.length === 0 ? null : each[at]!.join(join)));
    const first = texts[0] ?? null;
    if (first !== null && texts.every((text) => text === first)) told.push({ kind: 'fixed', text: first });
    else if (texts.some((text) => text !== null)) {
      const field = `text${fields.length + 1}`;
      fields.push(field);
      told.push({ kind: 'run', field });
      texts.forEach((text, i) => {
        inputs[i]![field] = text;
      });
    }
    if (at < anchors.length) told.push({ kind: 'fixed', text: anchors[at]! });
  }
  return { told, join, end: line.repeat(endLines), fields, inputs };
}

const UNSEEN = /[\u2028\u2029\ufeff]/g;

export function quoted(text: string): string {
  const singles = text.split("'").length - 1;
  const doubles = text.split('"').length - 1;
  const written =
    singles > doubles
      ? JSON.stringify(text)
      : `'${JSON.stringify(text).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
  return written.replace(UNSEEN, (mark) => `\\u${mark.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

const words = (id: string) => id.split('-');
const camel = (id: string) =>
  words(id)
    .map((word, i) => (i === 0 ? word : `${word[0]!.toUpperCase()}${word.slice(1)}`))
    .join('');
const pascal = (id: string) =>
  words(id)
    .map((word) => `${word[0]!.toUpperCase()}${word.slice(1)}`)
    .join('');

export const exportName = (id: string): string => (TAKEN.has(camel(id)) ? `${camel(id)}Role` : camel(id));

export function sourceOf(
  id: string,
  plan: Plan,
  captures: readonly Capture[],
  from: string,
  skill: SkillNative | null = null,
): string {
  const type = `${pascal(id)}Input`;
  const run = plan.fields.length > 0;
  const first = plan.told.findIndex((item) => item.kind === 'fixed');
  const partOf = (at: number): 'identity' | 'protocol' => (at === first ? 'identity' : 'protocol');
  const parts = plan.told.flatMap((item, at) => (item.kind === 'fixed' ? [partOf(at)] : ['task']));
  const names = [...new Set([...parts, 'role'])].sort();
  const lines = [`import { ${names.join(', ')} } from ${quoted(from)};`, ''];
  if (run) {
    lines.push(`export interface ${type} {`);
    for (const field of plan.fields) lines.push(`  readonly ${field}: string | null;`);
    lines.push('}', '');
  }
  lines.push(`export const ${exportName(id)} = role({`, `  id: ${quoted(id)},`, '  version: 1,', '  told: [');
  plan.told.forEach((item, at) => {
    lines.push(
      item.kind === 'fixed'
        ? `    ${partOf(at)}(${quoted(item.text)}),`
        : `    task.run((input: ${type}) => input.${item.field}),`,
    );
  });
  lines.push('  ],');
  if (plan.join !== '\n\n') lines.push(`  join: ${quoted(plan.join)},`);
  if (plan.end !== '') lines.push(`  end: ${quoted(plan.end)},`);
  if (skill !== null) {
    lines.push('  native: {', '    skill: {');
    if (skill.name !== id) lines.push(`      name: ${quoted(skill.name!)},`);
    lines.push(`      description: ${quoted(skill.description)},`, '    },', '  },');
  }
  if (run) {
    lines.push('  examples: [');
    captures.forEach((capture, i) => {
      lines.push(`    {`, `      name: ${quoted(capture.name)},`, '      input: {');
      for (const field of plan.fields)
        lines.push(
          `        ${field}: ${plan.inputs[i]![field] == null ? 'null' : quoted(plan.inputs[i]![field]!)},`,
        );
      lines.push('      },', '    },');
    });
    lines.push('  ],');
  }
  lines.push('});', '');
  return lines.join('\n');
}

const FRONTMATTER = /^---\nname: ([^\n]*)\ndescription: ([^\n]*)\n---\n\n/;

function scalar(raw: string): string | null {
  if (!raw.startsWith('"')) return raw;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

export function skillOf(captures: readonly Capture[]): { skill: SkillNative; bodies: Capture[] } | null {
  const heads = captures.map((capture) => FRONTMATTER.exec(capture.text));
  const first = heads[0];
  if (first === undefined || first === null || heads.some((head) => head?.[0] !== first[0])) return null;
  const name = scalar(first[1]!);
  const description = scalar(first[2]!);
  if (name === null || description === null || `${frontmatterOf(name, description)}\n` !== first[0])
    return null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64) return null;
  if (description.trim() === '' || description.length > 1024) return null;
  const bodies = captures.map((capture) => ({ ...capture, text: capture.text.slice(first[0].length) }));
  if (bodies.some((body) => /^[\r\n]*$/.test(body.text))) return null;
  return { skill: { name, description }, bodies };
}

export const toldText = <I>(role: Role<I>, input: I): string =>
  `${joined(
    writeTold(role, input).items.map((item) => item.text),
    role.join,
  )}${role.end}`;

function capturesFrom(cwd: string, files: readonly string[]): Capture[] {
  const captures = files.map((file) => {
    let raw: Buffer;
    try {
      raw = readFileSync(path.resolve(cwd, file));
    } catch (error) {
      throw new CastError('import', `Cast couldn't read the capture ${file}: ${(error as Error).message}`);
    }
    const text = raw.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(raw))
      throw new CastError('import', `${file} isn't UTF-8 text, so no role could tell it byte for byte.`);
    if (/^[\r\n]*$/.test(text)) throw new CastError('import', `${file} holds no text.`);
    const base = path.basename(file);
    return { name: base.replace(/\.[^.]*$/, '') || base, file, text };
  });
  const seen = new Set<string>();
  for (const capture of captures) {
    if (seen.has(capture.name))
      throw new CastError(
        'import',
        `Two captures are named "${capture.name}": each capture's file name, without its extension, names its example.`,
      );
    seen.add(capture.name);
  }
  return captures;
}

export async function importRole(
  cwd: string,
  id: string | undefined,
  files: readonly string[],
  out: string | undefined,
  from: string,
): Promise<Imported> {
  if (id === undefined || files.length === 0)
    throw new CastError(
      'usage',
      'Name the new role and give what its agent was told: rolecast import <id> <capture-file>...',
    );
  if (!ID.test(id))
    throw new CastError('usage', `"${id}" can't be a role's id: lowercase words joined by hyphens.`);
  const configured = await configAt(cwd);
  const file = out === undefined ? path.join(configured.root, 'roles', `${id}.ts`) : path.resolve(cwd, out);
  if (existsSync(file))
    throw new CastError(
      'usage',
      `${path.relative(cwd, file) || file} is already there: Cast writes a new role, never over a file.`,
    );
  if (roleFilesOf(configured).length > 0) {
    const project = await loadProject(cwd);
    const taken = project.roles.find((loaded) => loaded.role.id === id);
    if (taken !== undefined)
      throw new CastError('usage', `A role already has the id "${id}", in ${taken.file}.`);
  }
  const read = capturesFrom(cwd, files);
  const found = skillOf(read);
  const captures = found?.bodies ?? read;
  const plan = planOf(captures);
  const shown = path.relative(cwd, file) || file;
  let made: string | undefined;
  try {
    made = mkdirSync(path.dirname(file), { recursive: true });
  } catch (error) {
    throw new CastError('import', `Cast couldn't make the folder for ${shown}: ${(error as Error).message}`);
  }
  try {
    writeFileSync(file, sourceOf(id, plan, captures, from, found?.skill ?? null), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new CastError('usage', `${shown} is already there: Cast writes a new role, never over a file.`);
    throw new CastError('import', `Cast couldn't write ${shown}: ${(error as Error).message}`);
  }
  let written: Role<unknown> | undefined;
  try {
    written = Object.values(await importModule(file)).find(
      (value): value is Role<unknown> => isRole(value) && value.id === id,
    );
    if (written === undefined) throw new CastError('import', `it holds no role "${id}".`);
  } catch (error) {
    rmSync(made ?? file, { recursive: true, force: true });
    throw new CastError(
      'import',
      `Cast wrote ${shown} and couldn't load the role from it, so it removed the file: ${(error as Error).message}`,
    );
  }
  const role = written;
  const inputOf = (i: number) => (plan.fields.length === 0 ? undefined : role.examples[i]!.input);
  const examples = read.map((capture, i) => ({
    name: capture.name,
    capture: capture.file,
    bytes: Buffer.byteLength(capture.text),
    same:
      (found === null ? toldText(role, inputOf(i)) : renderSkill(role, inputOf(i)).skill) === capture.text,
  }));
  return {
    v: 1,
    ok: examples.every((example) => example.same),
    role: { id, version: written.version, hash: written.hash },
    file: path.relative(configured.root, file).split(path.sep).join('/'),
    inConfig: roleFilesOf(configured).includes(path.resolve(file)),
    skill: found !== null,
    sections: {
      fixed: plan.told.filter((item) => item.kind === 'fixed').length,
      run: plan.fields.length,
    },
    examples,
  };
}
