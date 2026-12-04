import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from './args.ts';
import { loadProject, roleNamed, type Project } from './config.ts';
import { CastError } from './errors.ts';
import { isObject } from './json.ts';
import { lockStateOf, readLock } from './lock.ts';
import { render, TARGETS, type RenderOptions, type Target } from './render.ts';
import type { Role } from './role.ts';
import { USAGE } from './usage.ts';
import { schemaValidator } from './schema.ts';
import { validate } from './validate.ts';
import { VERSION } from './version.ts';

export interface Said {
  code: number;
  out: string;
  err: string;
}

export interface Context {
  cwd: string;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function readJson(file: string, what: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new CastError('usage', `Cast can't read ${what} ${file}.`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new CastError('input', `${file} isn't JSON.`);
  }
}

interface Chosen {
  input: unknown;
  options: RenderOptions;
}

function inputFor(role: Role<unknown>, cwd: string, values: ReadonlyMap<string, string>): Chosen {
  const file = values.get('input');
  const example = values.get('example');
  if (file !== undefined && example !== undefined)
    throw new CastError('usage', 'Give --input or --example, not both.');
  if (example !== undefined) {
    const found = role.examples.find((candidate) => candidate.name === example);
    if (!found) {
      const names = role.examples.map((candidate) => `"${candidate.name}"`).join(', ');
      throw new CastError(
        'usage',
        `Role ${role.id} has no example "${example}". Its examples: ${names || 'none'}.`,
      );
    }
    return { input: found.input, options: {} };
  }
  if (file !== undefined) {
    const value = readJson(path.resolve(cwd, file), 'the input file');
    const valid = schemaValidator('input');
    if (!valid(value) || !isObject(value)) {
      const said = (valid.errors ?? [])
        .map((error) => `${error.instancePath || 'the file'} ${error.message ?? ''}`)
        .join('; ');
      throw new CastError(
        'input',
        `${file} isn't an input file ({"v": 1, "input": …, "options": {…}}): ${said}.`,
      );
    }
    return { input: value.input, options: (isObject(value.options) ? value.options : {}) as RenderOptions };
  }
  if (role.examples.length > 0) return { input: role.examples[0]!.input, options: {} };
  return { input: undefined, options: {} };
}

async function list(project: Project, asJson: boolean): Promise<Said> {
  const lock = readLock(project.lockFile);
  const roles = project.roles.map(({ role, file }) => ({
    id: role.id,
    version: role.version,
    hash: role.hash,
    file: path.relative(project.root, file),
    lock: lockStateOf(lock, role),
    parts: [...new Set(sectionParts(role))],
    tools: role.tools.map((declared) => declared.name),
    contract: 'schema' in role.contract ? 'schema' : 'endsWith' in role.contract ? 'tool' : 'none',
    examples: role.examples.map((example) => example.name),
  }));
  if (asJson) return { code: 0, out: json({ v: 1, roles }), err: '' };
  const lines = roles.map(
    (role) => `${role.id} v${role.version}  ${role.hash.slice(0, 12)}  ${role.lock.padEnd(8)}  ${role.file}`,
  );
  return { code: 0, out: `${lines.join('\n')}\n`, err: '' };
}

function sectionParts(role: Role<unknown>): string[] {
  const walk = (told: Role<unknown>['told']): string[] =>
    told.flatMap((item) => (item.kind === 'group' ? walk(item.told) : [item.part]));
  return walk(role.told);
}

async function renderCommand(
  project: Project,
  cwd: string,
  positional: readonly string[],
  values: ReadonlyMap<string, string>,
  asJson: boolean,
): Promise<Said> {
  const [id] = positional;
  if (id === undefined)
    throw new CastError('usage', 'Name the role to render: rolecast render <role> --target messages.');
  const target = values.get('target');
  if (target === undefined || !(TARGETS as readonly string[]).includes(target)) {
    throw new CastError('usage', `--target is one of: ${TARGETS.join(', ')}.`);
  }
  const { role } = roleNamed(project, id);
  const { input, options } = inputFor(role, cwd, values);
  const rendering = render(role, input, target as Target, options);
  if (asJson) return { code: 0, out: json(rendering), err: '' };
  return { code: 0, out: json(rendering.body), err: '' };
}

async function validateCommand(
  project: Project,
  cwd: string,
  positional: readonly string[],
  asJson: boolean,
): Promise<Said> {
  const [id, file] = positional;
  if (id === undefined || file === undefined)
    throw new CastError(
      'usage',
      'Name the role and the answer file: rolecast validate <role> <answer-file>.',
    );
  const { role } = roleNamed(project, id);
  let answer: string;
  try {
    answer = readFileSync(path.resolve(cwd, file), 'utf8');
  } catch {
    throw new CastError('usage', `Cast can't read the answer file ${file}.`);
  }
  const validation = validate(role, answer);
  const code = validation.ok ? 0 : 1;
  if (asJson) return { code, out: json(validation), err: '' };
  if (validation.ok) return { code, out: `The answer meets ${role.id}'s contract.\n`, err: '' };
  const lines = validation.failures.map((failure) => `${failure.code}: ${failure.says}`);
  return { code, out: '', err: `The answer doesn't meet ${role.id}'s contract:\n  ${lines.join('\n  ')}\n` };
}

const EXIT_ONE = new Set(['check', 'validate']);

function refusal(error: CastError, asJson: boolean): Said {
  const code = EXIT_ONE.has(error.code) ? 1 : 2;
  if (asJson)
    return {
      code,
      out: json({ v: 1, ok: false, error: { code: error.code, says: error.message } }),
      err: '',
    };
  return { code, out: '', err: `${error.message}\n` };
}

export async function command(args: readonly string[], context: Context): Promise<Said> {
  const [name, ...rest] = args;
  const help = ['help', '--help', '-h'];
  if (name === undefined || help.includes(name) || rest.some((arg) => arg === '--help' || arg === '-h')) {
    return { code: 0, out: `${USAGE}\n`, err: '' };
  }
  if (name === '--version' || name === '-v' || name === 'version')
    return { code: 0, out: `${VERSION}\n`, err: '' };
  const asJson = rest.includes('--json');
  try {
    if (name === 'list') {
      parseArgs(rest, [], ['json']);
      return await list(await loadProject(context.cwd), asJson);
    }
    if (name === 'render') {
      const parsed = parseArgs(rest, ['target', 'input', 'example'], ['json']);
      return await renderCommand(
        await loadProject(context.cwd),
        context.cwd,
        parsed.positional,
        parsed.values,
        asJson,
      );
    }
    if (name === 'validate') {
      const parsed = parseArgs(rest, [], ['json']);
      return await validateCommand(await loadProject(context.cwd), context.cwd, parsed.positional, asJson);
    }
    throw new CastError('usage', `rolecast doesn't know the command "${name}".\n\n${USAGE}`);
  } catch (error) {
    if (error instanceof CastError) return refusal(error, asJson);
    throw error;
  }
}
