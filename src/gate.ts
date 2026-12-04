import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

export interface RoleChange {
  readonly id: string;
  readonly file: string;
  readonly kind: 'added' | 'removed' | 'changed';
  readonly from?: { readonly version: number; readonly hash: string };
  readonly to?: { readonly version: number; readonly hash: string };
  readonly examples: readonly { readonly name: string; readonly diff: string }[];
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function repositoryRoot(cwd: string): string | null {
  try {
    return git(cwd, ['rev-parse', '--show-toplevel']);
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
      examples.set('(no example)', written(undefined));
    } catch {
      examples.set('(no example)', '');
    }
  }
  for (const example of role.examples) examples.set(example.name, written(example.input));
  return { id: role.id, version: role.version, hash: role.hash, file, examples };
}

export async function toldAt(project: Project, ref: string): Promise<Told[]> {
  const top = repositoryRoot(project.root);
  if (top === null) throw new CastError('usage', '--since needs the project in a git repository.');
  try {
    git(top, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  } catch {
    throw new CastError('usage', `--since names "${ref}", and git has no such commit here.`);
  }
  const scratch = path.join(project.root, '.rolecast');
  mkdirSync(scratch, { recursive: true });
  if (!existsSync(path.join(scratch, '.gitignore'))) writeFileSync(path.join(scratch, '.gitignore'), '*\n');
  const dir = path.join(scratch, `base-${process.pid}-${Date.now()}`);
  git(top, ['worktree', 'add', '--detach', '--quiet', dir, ref]);
  try {
    const root = path.join(dir, path.relative(top, project.root));
    if (findConfigIn(root) === null) return [];
    const base = await loadProject(root);
    return base.roles.map(({ role, file }) => toldOf(role, path.relative(root, file)));
  } finally {
    try {
      git(top, ['worktree', 'remove', '--force', dir]);
    } catch {
      rmSync(dir, { recursive: true, force: true });
      git(top, ['worktree', 'prune']);
    }
    if (readdirSync(scratch).every((entry) => entry === '.gitignore'))
      rmSync(scratch, { recursive: true, force: true });
  }
}

function lineDiff(before: string, after: string): string {
  const a = before.split('\n');
  const b = after.split('\n');
  const rows = a.length + 1;
  const cols = b.length + 1;
  const common: number[] = Array.from({ length: rows * cols }, () => 0);
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      common[i * cols + j] =
        a[i] === b[j]
          ? common[(i + 1) * cols + j + 1]! + 1
          : Math.max(common[(i + 1) * cols + j]!, common[i * cols + j + 1]!);
  const lines: { mark: ' ' | '-' | '+'; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ mark: ' ', text: a[i]! });
      i += 1;
      j += 1;
    } else if (i < a.length && (j === b.length || common[(i + 1) * cols + j]! >= common[i * cols + j + 1]!)) {
      lines.push({ mark: '-', text: a[i]! });
      i += 1;
    } else {
      lines.push({ mark: '+', text: b[j]! });
      j += 1;
    }
  }
  const near = lines.map((line, at) =>
    lines.slice(Math.max(0, at - 1), at + 2).some((other) => other.mark !== ' '),
  );
  const shown: string[] = [];
  let skipped = false;
  for (const [at, line] of lines.entries()) {
    if (near[at]) {
      shown.push(`${line.mark} ${line.text}`);
      skipped = false;
    } else if (!skipped) {
      shown.push('  …');
      skipped = true;
    }
  }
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
      return a === b ? [] : [{ name, diff: lineDiff(a, b) }];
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
  const told =
    changes.length === 0
      ? 'No role changed what its agent is told'
      : `${plural(changes.length, 'role changed', 'roles changed')} what ${changes.length === 1 ? 'its agent is' : 'their agents are'} told`;
  const summary = `${told}; ${counts}`;
  return summary.length <= SUMMARY_MOST ? summary : `${summary.slice(0, SUMMARY_MOST - 1)}…`;
}

const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const fence = (text: string) => {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  return '`'.repeat(longest + 1);
};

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
      : plural(change.examples.length, 'example', 'examples');
  return `| \`${change.id}\` | ${version} | ${what} |`;
}

function detailsOf(result: CheckResult, changes: readonly RoleChange[] | null): string | undefined {
  const parts: string[] = [];
  const findings = result.roles.flatMap((role) => role.findings.map((finding) => ({ role, finding })));
  if (findings.length > 0) {
    parts.push(
      [
        '### Findings',
        '',
        '| Role | Level | Rule | What it says |',
        '| --- | --- | --- | --- |',
        ...findings.map(
          ({ role, finding }) =>
            `| \`${role.id}\` | ${finding.level} | \`${finding.rule}\` | ${cell(finding.says)} |`,
        ),
      ].join('\n'),
    );
  }
  if (changes !== null && changes.length > 0) {
    parts.push(
      [
        '### What agents are told',
        '',
        '| Role | Version | What changed |',
        '| --- | --- | --- |',
        ...changes.map(changeLine),
      ].join('\n'),
    );
  }
  if (result.ignored.length > 0) {
    parts.push(
      result.ignored
        .map(
          (entry) =>
            `- \`${entry.name}\` is ignored in ${entry.role === undefined ? 'every role' : `\`${entry.role}\``}, because ${entry.reason}.`,
        )
        .join('\n'),
    );
  }
  let details = parts.join('\n\n');
  const diffs = (changes ?? []).flatMap((change) =>
    change.examples.map((example) => {
      const marks = fence(example.diff);
      return `#### \`${change.id}\`, example "${example.name}"\n\n${marks}diff\n${example.diff}\n${marks}`;
    }),
  );
  let left = 0;
  for (const [at, diff] of diffs.entries()) {
    const next = `${details}\n\n${diff}`;
    if (next.length > DETAILS_MOST - 200) {
      left = diffs.length - at;
      break;
    }
    details = next;
  }
  if (left > 0)
    details += `\n\n${plural(left, 'more diff doesn’t', 'more diffs don’t')} fit here: run \`rolecast check --gate --since <base>\` to see ${left === 1 ? 'it' : 'them'}.`;
  return details === '' ? undefined : details.trim();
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
  const top = repositoryRoot(project.root) ?? project.root;
  const inRepository = (file: string) =>
    path.relative(top, path.resolve(project.root, file)).split(path.sep).join('/');
  const annotations: GateAnnotation[] = [];
  for (const level of ['error', 'warning'] as const) {
    for (const role of result.roles) {
      for (const finding of role.findings.filter((each) => each.level === level)) {
        const line = finding.tool === undefined ? undefined : lineOf(project.root, role.file, finding.tool);
        annotations.push({
          file: inRepository(role.file),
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
    const message =
      change.kind === 'added'
        ? `A new role: what its agent is told starts here, at version ${change.to!.version}.`
        : change.kind === 'removed'
          ? 'The role is gone: no agent is told this any more.'
          : `What this role tells its agent changed${change.examples.length === 0 ? ': its tools, contract, defaults or native options' : `, in ${plural(change.examples.length, 'example', 'examples')}: ${change.examples.map((example) => `"${example.name}"`).join(', ')}`}. Version ${change.from!.version === change.to!.version ? `${change.to!.version}, not raised` : `${change.from!.version} → ${change.to!.version}`}.`;
    annotations.push({
      file: inRepository(change.file),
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
