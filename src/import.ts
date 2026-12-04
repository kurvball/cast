import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { configAt, importModule, loadProject, roleFilesOf } from './config.ts';
import { CastError } from './errors.ts';
import { isRole, joined, writeTold, type Role } from './role.ts';

export interface Capture {
  readonly name: string;
  readonly file: string;
  readonly text: string;
}

export type Planned =
  { readonly kind: 'fixed'; readonly text: string } | { readonly kind: 'run'; readonly field: string };

export interface Plan {
  readonly told: readonly Planned[];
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
  readonly sections: { readonly fixed: number; readonly run: number };
  readonly examples: readonly {
    readonly name: string;
    readonly capture: string;
    readonly bytes: number;
    readonly same: boolean;
  }[];
}

const PARAGRAPH = '\n\n';
const CELLS_MOST = 4_000_000;
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function shared(a: readonly string[], b: readonly string[]): string[] {
  const cols = b.length + 1;
  if ((a.length + 1) * cols > CELLS_MOST) return [];
  const longest = new Uint32Array((a.length + 1) * cols);
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      longest[i * cols + j] =
        a[i] === b[j]
          ? longest[(i + 1) * cols + j + 1]! + 1
          : Math.max(longest[(i + 1) * cols + j]!, longest[i * cols + j + 1]!);
  const kept: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept.push(a[i]!);
      i += 1;
      j += 1;
    } else if (longest[(i + 1) * cols + j]! >= longest[i * cols + j + 1]!) i += 1;
    else j += 1;
  }
  return kept;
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

const trailingNewlines = (text: string): number => text.length - text.replace(/\n+$/, '').length;

export function planOf(captures: readonly Capture[]): Plan {
  const endLength = Math.min(...captures.map((capture) => trailingNewlines(capture.text)));
  const bodies = captures.map((capture) => capture.text.slice(0, capture.text.length - endLength));
  const paragraphs = bodies.map((body) => body.split(PARAGRAPH));
  const anchors = paragraphs.slice(1).reduce((kept, each) => shared(kept, each), paragraphs[0]!);
  const slices = paragraphs.map((each) => slicesOf(each, anchors));
  const told: Planned[] = [];
  const fields: string[] = [];
  const inputs: Record<string, string | null>[] = captures.map(() => ({}));
  for (let at = 0; at <= anchors.length; at += 1) {
    if (slices.some((each) => each[at]!.length > 0)) {
      const field = `text${fields.length + 1}`;
      fields.push(field);
      told.push({ kind: 'run', field });
      slices.forEach((each, i) => {
        inputs[i]![field] = each[at]!.length === 0 ? null : each[at]!.join(PARAGRAPH);
      });
    }
    if (at < anchors.length) told.push({ kind: 'fixed', text: anchors[at]! });
  }
  return { told, end: '\n'.repeat(endLength), fields, inputs };
}

export function quoted(text: string): string {
  const singles = text.split("'").length - 1;
  const doubles = text.split('"').length - 1;
  if (singles > doubles) return JSON.stringify(text);
  return `'${JSON.stringify(text).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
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

const partOf = (at: number): 'identity' | 'protocol' => (at === 0 ? 'identity' : 'protocol');

export function sourceOf(id: string, plan: Plan, captures: readonly Capture[], from: string): string {
  const type = `${pascal(id)}Input`;
  const run = plan.fields.length > 0;
  const parts = plan.told.flatMap((item, at) => (item.kind === 'fixed' ? [partOf(at)] : ['task']));
  const names = [...new Set([...parts, 'role'])].sort();
  const lines = [`import { ${names.join(', ')} } from ${quoted(from)};`, ''];
  if (run) {
    lines.push(`export interface ${type} {`);
    for (const field of plan.fields) lines.push(`  readonly ${field}: string | null;`);
    lines.push('}', '');
  }
  lines.push(`export const ${camel(id)} = role({`, `  id: ${quoted(id)},`, '  version: 1,', '  told: [');
  plan.told.forEach((item, at) => {
    lines.push(
      item.kind === 'fixed'
        ? `    ${partOf(at)}(${quoted(item.text)}),`
        : `    task.run((input: ${type}) => input.${item.field}),`,
    );
  });
  lines.push('  ],');
  if (plan.end !== '') lines.push(`  end: ${quoted(plan.end)},`);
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
    if (text.replace(/\n+$/, '') === '') throw new CastError('import', `${file} holds no text.`);
    return { name: path.basename(file).replace(/\.[^.]*$/, ''), file, text };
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
    throw new CastError('usage', `${file} is already there: Cast writes a new role, never over a file.`);
  if (roleFilesOf(configured).length > 0) {
    const project = await loadProject(cwd);
    const taken = project.roles.find((loaded) => loaded.role.id === id);
    if (taken !== undefined)
      throw new CastError('usage', `A role already has the id "${id}", in ${taken.file}.`);
  }
  const captures = capturesFrom(cwd, files);
  const plan = planOf(captures);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, sourceOf(id, plan, captures, from));
  const written = Object.values(await importModule(file)).find(
    (value): value is Role<unknown> => isRole(value) && value.id === id,
  );
  if (written === undefined)
    throw new CastError('import', `${file} was written, and Cast found no role "${id}" in it.`);
  const examples = captures.map((capture, i) => ({
    name: capture.name,
    capture: capture.file,
    bytes: Buffer.byteLength(capture.text),
    same:
      toldText(written, plan.fields.length === 0 ? undefined : written.examples[i]!.input) === capture.text,
  }));
  return {
    v: 1,
    ok: examples.every((example) => example.same),
    role: { id, version: written.version, hash: written.hash },
    file: path.relative(configured.root, file).split(path.sep).join('/'),
    inConfig: roleFilesOf(configured).includes(path.resolve(file)),
    sections: {
      fixed: plan.told.filter((item) => item.kind === 'fixed').length,
      run: plan.fields.length,
    },
    examples,
  };
}
