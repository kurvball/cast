import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from './args.ts';
import { loadProject, roleNamed, type Project } from './config.ts';
import { CastError } from './errors.ts';
import { isObject } from './json.ts';
import { checkRoles } from './check.ts';
import { announcementsAt, changesOf, toldAt, toldOf } from './gate.ts';
import { gateAnswer } from './gate-answer.ts';
import { toldDiff } from './told-diff.ts';
import { play, readScript } from './fake.ts';
import { importRole } from './import.ts';
import { lockStateOf, readLock, writeLock } from './lock.ts';
import { render, renderTurn, TARGETS, type RenderOptions, type Target } from './render.ts';
import type { Role } from './role.ts';
import { turnRole, turnsOf, type Turns } from './turns.ts';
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

function inputFor(
  role: Role<unknown>,
  cwd: string,
  values: ReadonlyMap<string, string>,
  turn?: string,
): Chosen {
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
        `Role ${role.id}${turn === undefined ? '' : `'s turn "${turn}"`} has no example "${example}". Its examples: ${names || 'none'}.`,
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
    ...(turnsOf(role).length === 0
      ? {}
      : {
          turns: turnsOf(role).map(([name, each]) => ({
            name,
            fresh: each.fresh,
            examples: each.examples.map((example) => example.name),
          })),
        }),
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
  const turn = values.get('turn');
  if (turn !== undefined) {
    const { input, options } = inputFor(turnRole(role as Role<unknown, Turns>, turn), cwd, values, turn);
    const rendering = renderTurn(
      role as Role<unknown, Turns>,
      turn,
      input,
      target as Exclude<Target, 'skill'>,
      options,
    );
    if (asJson) return { code: 0, out: json(rendering), err: '' };
    if ('message' in rendering)
      return {
        code: 0,
        out: typeof rendering.message === 'string' ? rendering.message : json(rendering.message),
        err: '',
      };
    if ('prompt' in rendering) return { code: 0, out: rendering.prompt, err: '' };
    if ('firstMessage' in rendering) return { code: 0, out: rendering.firstMessage, err: '' };
    if ('body' in rendering) return { code: 0, out: json(rendering.body), err: '' };
    return { code: 0, out: json(rendering), err: '' };
  }
  const { input, options } = inputFor(role, cwd, values);
  const rendering = render(role, input, target as Target, options);
  if (asJson) return { code: 0, out: json(rendering), err: '' };
  if (rendering.target === 'claude-code') return { code: 0, out: rendering.firstMessage, err: '' };
  if (rendering.target === 'agent-sdk') return { code: 0, out: rendering.prompt, err: '' };
  if (rendering.target === 'skill') return { code: 0, out: rendering.skill, err: '' };
  if (rendering.target === 'messages') return { code: 0, out: json(rendering.body), err: '' };
  return { code: 0, out: json(rendering), err: '' };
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
  if (validation.ok) return { code, out: `The answer meets the contract of the role ${role.id}.\n`, err: '' };
  const lines = validation.failures.map((failure) => `${failure.code}: ${failure.says}`);
  return {
    code,
    out: '',
    err: `The answer doesn't meet the contract of the role ${role.id}:\n  ${lines.join('\n  ')}\n`,
  };
}

async function gateCommand(project: Project, since: string | undefined, announced: boolean): Promise<Said> {
  const result = checkRoles(
    project.roles.map(({ role, file }) => ({ role, file: path.relative(project.root, file) })),
    readLock(project.lockFile),
    project.config.check ?? {},
  );
  const announcements = since !== undefined && announced ? announcementsAt(project, since) : null;
  const changes =
    since === undefined
      ? null
      : changesOf(
          project.roles.map(({ role, file }) => toldOf(role, path.relative(project.root, file))),
          await toldAt(project, since),
        );
  const answer = gateAnswer(project, result, changes, announcements);
  return { code: answer.ok ? 0 : 1, out: json(answer), err: '' };
}

async function diffCommand(project: Project, since: string): Promise<Said> {
  const changes = changesOf(
    project.roles.map(({ role, file }) => toldOf(role, path.relative(project.root, file))),
    await toldAt(project, since),
  );
  return { code: 0, out: toldDiff(changes, since), err: '' };
}

async function importCommand(
  cwd: string,
  positional: readonly string[],
  values: ReadonlyMap<string, string>,
  asJson: boolean,
): Promise<Said> {
  const [id, ...files] = positional;
  const imported = await importRole(
    cwd,
    id,
    files,
    values.get('out'),
    values.get('from') ?? '@kurvball/cast',
  );
  const code = imported.ok ? 0 : 1;
  if (asJson) return { code, out: json(imported), err: '' };
  const kinds = `${imported.sections.fixed} fixed ${imported.sections.fixed === 1 ? 'section' : 'sections'} and ${imported.sections.run} per-run ${imported.sections.run === 1 ? 'section' : 'sections'}`;
  const lines = [`Wrote ${imported.file}: the role ${imported.role.id}, version 1, ${kinds}.`];
  const missed = imported.examples.filter((example) => !example.same);
  lines.push(
    missed.length === 0
      ? `It tells its agent each capture byte for byte: ${imported.examples.map((example) => `${example.name} (${example.bytes} bytes)`).join(', ')}.`
      : `It doesn't tell its agent ${missed.map((example) => example.name).join(', ')} byte for byte, which is a bug in Cast: please report it with the captures.`,
  );
  const opens = (file: string) => {
    try {
      return /^\ufeff?---\r?\n/.test(readFileSync(path.resolve(cwd, file), 'utf8'));
    } catch {
      return false;
    }
  };
  if (!imported.skill && files.length > 0 && files.every(opens))
    lines.push(
      "Its captures open with --- and aren't read as skill files, so that stays part of the text: a skill file has one shared frontmatter, a valid name then description, each as Cast writes it, with LF line ends.",
    );
  if (imported.skill)
    lines.push(
      `Its captures are skill files: rolecast render ${imported.role.id} --target skill gives each back, frontmatter and all.`,
    );
  if (!imported.inConfig)
    lines.push(`The config's roles don't include ${imported.file}: add it to \`roles\`, or move the file.`);
  if (imported.sections.run > 0)
    lines.push(
      'Next: give its inputs real names, build each per-run section from your data instead of its text, and run rolecast check.',
    );
  return code === 0
    ? { code, out: `${lines.join('\n')}\n`, err: '' }
    : { code, out: '', err: `${lines.join('\n')}\n` };
}

async function checkCommand(project: Project, writeTheLock: boolean, asJson: boolean): Promise<Said> {
  const lock = readLock(project.lockFile);
  const result = checkRoles(
    project.roles.map(({ role, file }) => ({ role, file: path.relative(project.root, file) })),
    lock,
    project.config.check ?? {},
  );
  let wrote = false;
  if (writeTheLock && result.ok) {
    writeLock(
      project.lockFile,
      project.roles.map((loaded) => loaded.role),
    );
    wrote = true;
  }
  const code = result.ok ? 0 : 1;
  if (asJson)
    return {
      code,
      out: json({ ...result, lock: wrote ? path.relative(project.root, project.lockFile) : null }),
      err: '',
    };
  const lines = result.roles.flatMap((role) => [
    `${role.id} v${role.version}  ${role.hash.slice(0, 12)}  ${role.lock}`,
    ...role.findings.map((finding) => `  ${finding.level} ${finding.rule}: ${finding.says}`),
  ]);
  const ignoredLines = result.ignored.map(
    (entry) =>
      `ignored ${entry.name} in ${entry.role ?? 'every role'}, because ${entry.reason}: ${entry.skippedIn.length === 0 ? 'it skipped nothing, so remove it' : `it skipped a mention in ${entry.skippedIn.join(', ')}`}.`,
  );
  const summary = `${result.roles.length} ${result.roles.length === 1 ? 'role' : 'roles'}: ${result.errors} ${result.errors === 1 ? 'error' : 'errors'}, ${result.warnings} ${result.warnings === 1 ? 'warning' : 'warnings'}${result.ignored.length === 0 ? '' : `, ${result.ignored.length} ignored ${result.ignored.length === 1 ? 'name' : 'names'}`}.`;
  const lockLine = wrote
    ? `Wrote ${path.relative(project.root, project.lockFile)}.`
    : writeTheLock
      ? 'The lock was not written: fix the errors first.'
      : '';
  const text = [...lines, ...ignoredLines, summary, ...(lockLine ? [lockLine] : [])].join('\n');
  return result.ok ? { code, out: `${text}\n`, err: '' } : { code, out: '', err: `${text}\n` };
}

async function playCommand(
  project: Project,
  cwd: string,
  positional: readonly string[],
  values: ReadonlyMap<string, string>,
  asJson: boolean,
): Promise<Said> {
  const [id] = positional;
  const file = values.get('script');
  if (id === undefined || file === undefined)
    throw new CastError('usage', 'Name the role and the script: rolecast play <role> --script <file>.');
  const { role } = roleNamed(project, id);
  const { input, options } = inputFor(role, cwd, values);
  const result = play(role, input, readScript(readJson(path.resolve(cwd, file), 'the script')), options.fake);
  const code = result.ok ? 0 : 1;
  if (asJson) return { code, out: json(result), err: '' };
  const lines = result.steps.map((step) => {
    const what = step.kind === 'call' ? `calls ${step.name}` : step.kind === 'answer' ? 'answers' : 'fails';
    const why = step.failures.map((failure) => `${failure.code}: ${failure.says}`).join('; ');
    return `${String(step.step).padStart(2)}  ${what}${step.ok ? '' : `  ✗ ${why}`}`;
  });
  const record = result.record;
  if (result.end.code === 'no_answer' || result.end.code === 'after_end')
    lines.push(`    ✗ ${result.end.code}: ${result.end.says}`);
  lines.push(
    `${role.id} ${record.outcome} on the fake engine, ${record.toolCalls.length} tool ${record.toolCalls.length === 1 ? 'call' : 'calls'}, rendering ${record.rendering.slice(0, 12)}.`,
  );
  const text = `${lines.join('\n')}\n`;
  return result.ok ? { code, out: text, err: '' } : { code, out: '', err: text };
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
  const asJson = rest.includes('--json') && !rest.includes('--gate');
  try {
    if (name === 'list') {
      parseArgs(rest, [], ['json']);
      return await list(await loadProject(context.cwd), asJson);
    }
    if (name === 'render') {
      const parsed = parseArgs(rest, ['target', 'turn', 'input', 'example'], ['json']);
      return await renderCommand(
        await loadProject(context.cwd),
        context.cwd,
        parsed.positional,
        parsed.values,
        asJson,
      );
    }
    if (name === 'check') {
      const parsed = parseArgs(rest, ['since', 'announce-from'], ['json', 'lock', 'gate']);
      if (parsed.flags.has('gate')) {
        if (parsed.flags.has('lock') || parsed.flags.has('json'))
          throw new CastError(
            'usage',
            '`--gate` answers a pull request’s gate and writes nothing: it takes `--since`, and no `--lock` or `--json`.',
          );
        const from = parsed.values.get('announce-from');
        if (from !== undefined && from !== 'changesets')
          throw new CastError('usage', `\`--announce-from\` takes changesets, not "${from}".`);
        if (from !== undefined && !parsed.values.has('since'))
          throw new CastError(
            'usage',
            '`--announce-from changesets` reads the changesets a change adds, so it needs `--since` to know the base.',
          );
        return await gateCommand(
          await loadProject(context.cwd),
          parsed.values.get('since'),
          from !== undefined,
        );
      }
      if (parsed.values.has('since') || parsed.values.has('announce-from'))
        throw new CastError('usage', '`--since` and `--announce-from` go with `--gate`.');
      return await checkCommand(await loadProject(context.cwd), parsed.flags.has('lock'), asJson);
    }
    if (name === 'diff') {
      const parsed = parseArgs(rest, ['since'], []);
      const since = parsed.values.get('since');
      if (since === undefined || parsed.positional.length > 0)
        throw new CastError(
          'usage',
          '`rolecast diff` takes `--since <ref>`, the commit to compare with, such as the last release’s tag.',
        );
      return await diffCommand(await loadProject(context.cwd), since);
    }
    if (name === 'import') {
      const parsed = parseArgs(rest, ['out', 'from'], ['json']);
      return await importCommand(context.cwd, parsed.positional, parsed.values, asJson);
    }
    if (name === 'play') {
      const parsed = parseArgs(rest, ['script', 'input', 'example'], ['json']);
      return await playCommand(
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
