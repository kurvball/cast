import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { CheckResult, Finding } from './check.ts';
import { findConfigIn, loadProject, type Project } from './config.ts';
import { CastError } from './errors.ts';
import { joined, writeTold, type Role } from './role.ts';
import { VERSION } from './version.ts';

export const GATE_ANSWER = 'https://marquee.kurvball.ca/schema/v1/check.schema.json#/$defs/answer';

const SUMMARY_MOST = 200;
const DETAILS_MOST = 10_000;
const ANNOTATIONS_MOST = 1000;
const DIFF_CELLS_MOST = 4_000_000;
const NO_EXAMPLE = '';
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

export interface GateAnnotation {
  file: string;
  line?: number;
  level: 'error' | 'warning' | 'notice';
  title: string;
  message: string;
  id: string;
}

export interface GateAnswer {
  v: 1;
  ok: boolean;
  summary: string;
  details?: string;
  annotations?: GateAnnotation[];
  tool: { name: 'cast'; version: string };
}

export interface Told {
  readonly id: string;
  readonly version: number;
  readonly hash: string;
  readonly file: string;
  readonly examples: ReadonlyMap<string, string>;
}

export interface ExampleChange {
  readonly name: string;
  readonly before: string;
  readonly after: string;
}

export interface RoleChange {
  readonly id: string;
  readonly file: string;
  readonly kind: 'added' | 'removed' | 'changed';
  readonly from?: { readonly version: number; readonly hash: string };
  readonly to?: { readonly version: number; readonly hash: string };
  readonly examples: readonly ExampleChange[];
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

const real = (folder: string): string => {
  try {
    return realpathSync(folder);
  } catch {
    return path.resolve(folder);
  }
};

export function repositoryRoot(cwd: string): string | null {
  try {
    return real(git(cwd, ['rev-parse', '--show-toplevel']));
  } catch {
    return null;
  }
}

export function toldOf(role: Role<unknown>, file: string): Told {
  const examples = new Map<string, string>();
  const written = (input: unknown) => {
    const writing = writeTold(role, input);
    return `${joined(
      writing.items.map((item) => item.text),
      role.join,
    )}${role.end}`;
  };
  if (role.examples.length === 0) {
    try {
      examples.set(NO_EXAMPLE, written(undefined));
    } catch {
      examples.set(NO_EXAMPLE, '');
    }
  }
  for (const example of role.examples) examples.set(example.name, written(example.input));
  return { id: role.id, version: role.version, hash: role.hash, file, examples };
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

function removeCheckout(top: string, dir: string): void {
  try {
    git(top, ['worktree', 'remove', '--force', dir]);
  } catch {
    rmSync(dir, { recursive: true, force: true });
    try {
      git(top, ['worktree', 'prune']);
    } catch {
      return;
    }
  }
}

function clearStale(top: string, scratch: string): void {
  if (!existsSync(scratch)) return;
  for (const entry of readdirSync(scratch)) {
    const pid = /^base-(\d+)-\d+$/.exec(entry)?.[1];
    if (pid !== undefined && !alive(Number(pid))) removeCheckout(top, path.join(scratch, entry));
  }
}

function clearScratch(scratch: string): void {
  if (existsSync(scratch) && readdirSync(scratch).every((entry) => entry === '.gitignore'))
    rmSync(scratch, { recursive: true, force: true });
}

export function baseOf(top: string, ref: string): string {
  if (ref.startsWith('-'))
    throw new CastError('usage', `--since names "${ref}", and a commit can't start with "-".`);
  try {
    git(top, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
  } catch {
    throw new CastError('usage', `--since names "${ref}", and git has no such commit here.`);
  }
  try {
    return git(top, ['merge-base', 'HEAD', ref]);
  } catch {
    throw new CastError(
      'usage',
      `git finds no commit this branch shares with "${ref}", so there is nothing to compare with: fetch the history of both, such as actions/checkout with fetch-depth: 0.`,
    );
  }
}

export async function toldAt(project: Project, ref: string): Promise<Told[]> {
  const top = repositoryRoot(project.root);
  if (top === null) throw new CastError('usage', '--since needs the project in a git repository.');
  const root = real(project.root);
  const base = baseOf(top, ref);
  const scratch = path.join(root, '.rolecast');
  const dir = path.join(scratch, `base-${process.pid}-${Date.now()}`);
  const stop = (signal: NodeJS.Signals) => {
    removeCheckout(top, dir);
    clearScratch(scratch);
    process.kill(process.pid, signal);
  };
  for (const signal of SIGNALS) process.once(signal, stop);
  try {
    clearStale(top, scratch);
    mkdirSync(scratch, { recursive: true });
    if (!existsSync(path.join(scratch, '.gitignore'))) writeFileSync(path.join(scratch, '.gitignore'), '*\n');
    try {
      git(top, ['worktree', 'add', '--detach', '--quiet', dir, base]);
    } catch (error) {
      const said = (error as { stderr?: string }).stderr?.trim() || String(error);
      throw new CastError('usage', `git couldn't check "${ref}" out to compare with: ${said}`);
    }
    const at = path.join(dir, path.relative(top, root));
    if (findConfigIn(at) === null) return [];
    const loaded = await loadProject(at);
    return loaded.roles.map(({ role, file }) => toldOf(role, path.relative(at, file)));
  } finally {
    for (const signal of SIGNALS) process.removeListener(signal, stop);
    removeCheckout(top, dir);
    clearScratch(scratch);
  }
}

export function lineDiff(before: string, after: string): string {
  const a = before.split('\n');
  const b = after.split('\n');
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
  const middle: { mark: ' ' | '-' | '+'; text: string }[] = [];
  if ((x.length + 1) * (y.length + 1) > DIFF_CELLS_MOST) {
    for (const text of x) middle.push({ mark: '-', text });
    for (const text of y) middle.push({ mark: '+', text });
  } else {
    const cols = y.length + 1;
    const common = new Uint32Array((x.length + 1) * cols);
    for (let i = x.length - 1; i >= 0; i -= 1)
      for (let j = y.length - 1; j >= 0; j -= 1)
        common[i * cols + j] =
          x[i] === y[j]
            ? common[(i + 1) * cols + j + 1]! + 1
            : Math.max(common[(i + 1) * cols + j]!, common[i * cols + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        middle.push({ mark: ' ', text: x[i]! });
        i += 1;
        j += 1;
      } else if (
        i < x.length &&
        (j === y.length || common[(i + 1) * cols + j]! >= common[i * cols + j + 1]!)
      ) {
        middle.push({ mark: '-', text: x[i]! });
        i += 1;
      } else {
        middle.push({ mark: '+', text: y[j]! });
        j += 1;
      }
    }
  }
  const lines = [
    ...a.slice(Math.max(0, head - 1), head).map((text) => ({ mark: ' ' as const, text })),
    ...middle,
    ...a.slice(a.length - tail, a.length - tail + 1).map((text) => ({ mark: ' ' as const, text })),
  ];
  const near = lines.map((line, at) =>
    lines.slice(Math.max(0, at - 1), at + 2).some((other) => other.mark !== ' '),
  );
  const shown: string[] = head > 1 ? ['  …'] : [];
  let skipped = head > 1;
  for (const [at, line] of lines.entries()) {
    if (near[at]) {
      shown.push(`${line.mark} ${line.text}`);
      skipped = false;
    } else if (!skipped) {
      shown.push('  …');
      skipped = true;
    }
  }
  if (tail > 1 && !skipped) shown.push('  …');
  return shown.join('\n');
}

export function changesOf(head: readonly Told[], base: readonly Told[]): RoleChange[] {
  const before = new Map(base.map((told) => [told.id, told]));
  const now = new Map(head.map((told) => [told.id, told]));
  const changes: RoleChange[] = [];
  for (const told of head) {
    const was = before.get(told.id);
    if (was === undefined) {
      changes.push({ id: told.id, file: told.file, kind: 'added', to: told, examples: [] });
      continue;
    }
    if (was.hash === told.hash) continue;
    const names = [...new Set([...was.examples.keys(), ...told.examples.keys()])];
    const examples = names.flatMap((name) => {
      const a = was.examples.get(name) ?? '';
      const b = told.examples.get(name) ?? '';
      return a === b ? [] : [{ name, before: a, after: b }];
    });
    changes.push({
      id: told.id,
      file: told.file,
      kind: 'changed',
      from: { version: was.version, hash: was.hash },
      to: { version: told.version, hash: told.hash },
      examples,
    });
  }
  for (const was of base)
    if (!now.has(was.id))
      changes.push({ id: was.id, file: was.file, kind: 'removed', from: was, examples: [] });
  return changes.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function summaryOf(result: CheckResult, changes: readonly RoleChange[] | null): string {
  const counts = `${result.errors === 0 ? 'no error' : plural(result.errors, 'error', 'errors')}, ${result.warnings === 0 ? 'no warning' : plural(result.warnings, 'warning', 'warnings')}`;
  if (changes === null) return `${plural(result.roles.length, 'role', 'roles')} checked: ${counts}`;
  const kinds = (['changed', 'added', 'removed'] as const)
    .map((kind) => ({ kind, count: changes.filter((change) => change.kind === kind).length }))
    .filter(({ count }) => count > 0);
  const told =
    kinds.length === 0
      ? 'No role changed what its agent is told'
      : `What agents are told: ${kinds.map(({ kind, count }, i) => (i === 0 ? `${plural(count, 'role', 'roles')} ${kind}` : `${count} ${kind}`)).join(', ')}`;
  const summary = `${told}; ${counts}`;
  return summary.length <= SUMMARY_MOST ? summary : `${summary.slice(0, SUMMARY_MOST - 1)}…`;
}

export const markdown = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>|#~]/g, (mark) => `\\${mark}`)
    .replaceAll('@', '@\u200b');

const fence = (text: string) => {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  return '`'.repeat(longest + 1);
};

const exampleName = (name: string) =>
  name === NO_EXAMPLE ? 'its fixed text' : `example "${markdown(name)}"`;

function changeLine(change: RoleChange): string {
  if (change.kind === 'added') return `| \`${change.id}\` | new, ${change.to!.version} | added |`;
  if (change.kind === 'removed') return `| \`${change.id}\` | ${change.from!.version}, gone | removed |`;
  const version =
    change.from!.version === change.to!.version
      ? `${change.to!.version}, not raised`
      : `${change.from!.version} → ${change.to!.version}`;
  const what =
    change.examples.length === 0
      ? 'its tools, contract, defaults or native options'
      : change.examples.map((example) => exampleName(example.name)).join(', ');
  return `| \`${change.id}\` | ${version} | ${what} |`;
}

interface Budget {
  readonly value: () => string;
  readonly fits: (more: string) => boolean;
  readonly add: (more: string) => void;
}

function budgetOf(most: number): Budget {
  let text = '';
  return {
    value: () => text,
    fits: (more) => text.length + more.length + 2 <= most,
    add: (more) => {
      text = text === '' ? more : `${text}\n\n${more}`;
    },
  };
}

function table(budget: Budget, head: readonly string[], rows: readonly string[]): number {
  let taken = 0;
  let text = head.join('\n');
  for (const row of rows) {
    if (!budget.fits(`${text}\n${row}`)) break;
    text = `${text}\n${row}`;
    taken += 1;
  }
  if (taken === 0) return rows.length;
  budget.add(text);
  return rows.length - taken;
}

function detailsOf(result: CheckResult, changes: readonly RoleChange[] | null): string | undefined {
  const budget = budgetOf(DETAILS_MOST - 300);
  const left: string[] = [];
  const findings = result.roles.flatMap((role) => role.findings.map((finding) => ({ role, finding })));
  const findingsLeft = table(
    budget,
    ['### Findings', '', '| Role | Level | Rule | What it says |', '| --- | --- | --- | --- |'],
    findings.map(
      ({ role, finding }) =>
        `| \`${role.id}\` | ${finding.level} | \`${finding.rule}\` | ${markdown(finding.says)} |`,
    ),
  );
  if (findingsLeft > 0) left.push(plural(findingsLeft, 'finding', 'findings'));
  if (changes !== null && changes.length > 0) {
    const changesLeft = table(
      budget,
      ['### What agents are told', '', '| Role | Version | What changed |', '| --- | --- | --- |'],
      changes.map(changeLine),
    );
    if (changesLeft > 0) left.push(plural(changesLeft, 'changed role', 'changed roles'));
  }
  if (result.ignored.length > 0) {
    const lines = result.ignored.map(
      (entry) =>
        `- \`${entry.name}\` is ignored in ${entry.role === undefined ? 'every role' : `\`${entry.role}\``}, because ${markdown(entry.reason)}.`,
    );
    if (budget.fits(lines.join('\n'))) budget.add(lines.join('\n'));
    else left.push(plural(lines.length, 'ignored name', 'ignored names'));
  }
  let diffsLeft = 0;
  for (const change of changes ?? []) {
    for (const example of change.examples) {
      if (!budget.fits('x'.repeat(80))) {
        diffsLeft += 1;
        continue;
      }
      const diff = lineDiff(example.before, example.after);
      const marks = fence(diff);
      const block = `**\`${change.id}\`, ${exampleName(example.name)}**\n\n${marks}diff\n${diff}\n${marks}`;
      if (budget.fits(block)) budget.add(block);
      else diffsLeft += 1;
    }
  }
  if (diffsLeft > 0) left.push(plural(diffsLeft, 'diff', 'diffs'));
  if (left.length > 0)
    budget.add(
      `${left.join(', ')} more didn’t fit here: the annotations hold every finding and changed role, and \`rolecast render <role> --target claude-code --example <name>\` on each commit shows an example in full.`,
    );
  return budget.value() === '' ? undefined : budget.value();
}

function lineOf(root: string, file: string, word: string): number | undefined {
  const at = path.join(root, file);
  if (!existsSync(at)) return undefined;
  const pattern = new RegExp(
    `(?<![A-Za-z0-9_-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`,
  );
  const index = readFileSync(at, 'utf8')
    .split('\n')
    .findIndex((line) => pattern.test(line));
  return index === -1 ? undefined : index + 1;
}

function idOf(finding: Finding, role: string): string {
  return [finding.rule, role, finding.tool ?? finding.section ?? finding.description ?? finding.example ?? '']
    .filter((part) => part !== '')
    .join(':');
}

export function gateAnswer(
  project: Project,
  result: CheckResult,
  changes: readonly RoleChange[] | null,
): GateAnswer {
  const root = real(project.root);
  const top = repositoryRoot(root) ?? root;
  const inRepository = (file: string): string | null => {
    const relative = path.relative(top, path.resolve(root, file));
    return relative === '' || relative.startsWith('..') || path.isAbsolute(relative)
      ? null
      : relative.split(path.sep).join('/');
  };
  const annotations: GateAnnotation[] = [];
  for (const level of ['error', 'warning'] as const) {
    for (const role of result.roles) {
      const file = inRepository(role.file);
      if (file === null) continue;
      for (const finding of role.findings.filter((each) => each.level === level)) {
        const line = finding.tool === undefined ? undefined : lineOf(root, role.file, finding.tool);
        annotations.push({
          file,
          ...(line === undefined ? {} : { line }),
          level,
          title: finding.rule,
          message: finding.says,
          id: idOf(finding, role.id),
        });
      }
    }
  }
  for (const change of changes ?? []) {
    const file = inRepository(change.file);
    if (file === null) continue;
    const examples = change.examples.map((example) =>
      example.name === NO_EXAMPLE ? 'its fixed text' : `"${example.name}"`,
    );
    const message =
      change.kind === 'added'
        ? `A new role: what its agent is told starts here, at version ${change.to!.version}.`
        : change.kind === 'removed'
          ? 'The role is gone: no agent is told this any more.'
          : `What this role tells its agent changed${examples.length === 0 ? ': its tools, contract, defaults or native options' : ` in ${examples.join(', ')}`}. Version ${change.from!.version === change.to!.version ? `${change.to!.version}, not raised` : `${change.from!.version} → ${change.to!.version}`}.`;
    annotations.push({
      file,
      level: 'notice',
      title: `told-${change.kind}`,
      message,
      id: `told-${change.kind}:${change.id}`,
    });
  }
  const details = detailsOf(result, changes);
  return {
    v: 1,
    ok: result.ok,
    summary: summaryOf(result, changes),
    ...(details === undefined ? {} : { details }),
    ...(annotations.length === 0 ? {} : { annotations: annotations.slice(0, ANNOTATIONS_MOST) }),
    tool: { name: 'cast', version: VERSION },
  };
}
