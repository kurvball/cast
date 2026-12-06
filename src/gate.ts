import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { announcementsSince, changesetsAt, type Announcements } from './announce.ts';
import { findConfigIn, loadProject, pathIn, type Project } from './config.ts';
import { CastError } from './errors.ts';
import { joined, writeTold, type Role } from './role.ts';
import { turnRole, turnsOf } from './turns.ts';

const DIFF_CELLS_MOST = 4_000_000;
export const NO_EXAMPLE = '';
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

export interface Told {
  readonly id: string;
  readonly version: number;
  readonly hash: string;
  readonly file: string;
  readonly examples: ReadonlyMap<string, string>;
  readonly turns?: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

export interface ExampleChange {
  readonly turn?: string;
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
  readonly turns?: true;
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export const real = (folder: string): string => {
  try {
    return realpathSync.native(folder);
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

function examplesOf(played: Role<unknown>): Map<string, string> {
  const examples = new Map<string, string>();
  const written = (input: unknown) => {
    const writing = writeTold(played, input);
    return `${joined(
      writing.items.map((item) => item.text),
      played.join,
    )}${played.end}`;
  };
  if (played.examples.length === 0) {
    try {
      examples.set(NO_EXAMPLE, written(undefined));
    } catch {
      examples.set(NO_EXAMPLE, '');
    }
  }
  for (const example of played.examples) examples.set(example.name, written(example.input));
  return examples;
}

export function toldOf(role: Role<unknown>, file: string): Told {
  const examples = examplesOf(role);
  const named = turnsOf(role);
  return {
    id: role.id,
    version: role.version,
    hash: role.hash,
    file,
    examples,
    ...(named.length === 0
      ? {}
      : { turns: new Map(named.map(([name]) => [name, examplesOf(turnRole(role, name))])) }),
  };
}

function differing(
  was: ReadonlyMap<string, string>,
  now: ReadonlyMap<string, string>,
  turn?: string,
): ExampleChange[] {
  return [...new Set([...was.keys(), ...now.keys()])].flatMap((name) => {
    const before = was.get(name) ?? '';
    const after = now.get(name) ?? '';
    return before === after ? [] : [{ ...(turn === undefined ? {} : { turn }), name, before, after }];
  });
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
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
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
    return loaded.roles.map(({ role, file }) => toldOf(role, pathIn(at, file)));
  } finally {
    for (const signal of SIGNALS) process.removeListener(signal, stop);
    removeCheckout(top, dir);
    clearScratch(scratch);
  }
}

export function announcementsAt(project: Project, ref: string): Announcements {
  const top = repositoryRoot(project.root);
  if (top === null) throw new CastError('usage', '--since needs the project in a git repository.');
  if (!changesetsAt(top))
    throw new CastError(
      'usage',
      '`--announce-from changesets` reads the changesets in `.changeset/` at the top of the repository, and there is no such folder.',
    );
  return announcementsSince(top, baseOf(top, ref));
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
    const none = new Map<string, ReadonlyMap<string, string>>();
    const [wasTurns, nowTurns] = [was.turns ?? none, told.turns ?? none];
    const examples = [
      ...differing(was.examples, told.examples),
      ...[...new Set([...wasTurns.keys(), ...nowTurns.keys()])].flatMap((turn) =>
        differing(wasTurns.get(turn) ?? new Map(), nowTurns.get(turn) ?? new Map(), turn),
      ),
    ];
    changes.push({
      id: told.id,
      file: told.file,
      kind: 'changed',
      from: { version: was.version, hash: was.hash },
      to: { version: told.version, hash: told.hash },
      examples,
      ...(was.turns === undefined && told.turns === undefined ? {} : { turns: true as const }),
    });
  }
  for (const was of base)
    if (!now.has(was.id))
      changes.push({ id: was.id, file: was.file, kind: 'removed', from: was, examples: [] });
  return changes.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}
