import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Announced, Announcements, Unreadable } from './announce.ts';
import type { CheckResult, Finding } from './check.ts';
import type { Project } from './config.ts';
import { lineDiff, NO_EXAMPLE, real, repositoryRoot, type RoleChange } from './gate.ts';
import { VERSION } from './version.ts';

export const GATE_ANSWER = 'https://marquee.kurvball.ca/schema/v1/check.schema.json#/$defs/answer';

const SUMMARY_MOST = 200;
const DETAILS_MOST = 10_000;
const ANNOTATIONS_MOST = 1000;
const ID_MOST = 200;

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

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

interface Verdict {
  readonly unannounced: ReadonlySet<string>;
  readonly where: ReadonlyMap<string, readonly string[]>;
  readonly unknown: readonly Announced[];
  readonly unreadable: readonly Unreadable[];
}

function once<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function verdictOf(
  result: CheckResult,
  changes: readonly RoleChange[] | null,
  announcements: Announcements | null,
): Verdict | null {
  if (changes === null || announcements === null) return null;
  const where = new Map<string, string[]>();
  for (const entry of announcements.announced) {
    const files = where.get(entry.role) ?? [];
    if (!files.includes(entry.file)) files.push(entry.file);
    where.set(entry.role, files);
  }
  const known = new Set([...result.roles.map((role) => role.id), ...changes.map((change) => change.id)]);
  return {
    unannounced: new Set(changes.filter((change) => !where.has(change.id)).map((change) => change.id)),
    where,
    unknown: once(
      announcements.announced.filter((entry) => !known.has(entry.role)),
      (entry) => `${entry.file}\0${entry.role}`,
    ),
    unreadable: once(announcements.unreadable, (entry) => `${entry.file}\0${entry.text}`),
  };
}

function summaryOf(
  result: CheckResult,
  changes: readonly RoleChange[] | null,
  verdict: Verdict | null,
): string {
  const errors =
    result.errors + (verdict === null ? 0 : verdict.unannounced.size + verdict.unreadable.length);
  const warnings = result.warnings;
  const counts = `${errors === 0 ? 'no error' : plural(errors, 'error', 'errors')}, ${warnings === 0 ? 'no warning' : plural(warnings, 'warning', 'warnings')}`;
  if (changes === null) return `${plural(result.roles.length, 'role', 'roles')} checked: ${counts}`;
  const kinds = (['changed', 'added', 'removed'] as const)
    .map((kind) => ({ kind, count: changes.filter((change) => change.kind === kind).length }))
    .filter(({ count }) => count > 0);
  const unannounced =
    verdict === null || verdict.unannounced.size === 0 ? '' : `, ${verdict.unannounced.size} not announced`;
  const told =
    kinds.length === 0
      ? 'No role changed what its agent is told'
      : `What agents are told: ${kinds.map(({ kind, count }, i) => (i === 0 ? `${plural(count, 'role', 'roles')} ${kind}` : `${count} ${kind}`)).join(', ')}${unannounced}`;
  const summary = `${told}; ${counts}`;
  return summary.length <= SUMMARY_MOST ? summary : `${summary.slice(0, SUMMARY_MOST - 1)}…`;
}

export const markdown = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>|#~]/g, (mark) => `\\${mark}`)
    .replaceAll('@', '@\u200b');

export const fence = (text: string) => {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  return '`'.repeat(longest + 1);
};

export const exampleName = ({ turn, name }: { turn?: string; name: string }) =>
  `${turn === undefined ? '' : `turn "${markdown(turn)}", `}${name === NO_EXAMPLE ? 'its fixed text' : `example "${markdown(name)}"`}`;

export const code = (text: string) => `\`${text.replace(/[`\n|]/g, '')}\``;

const outsideExamples = (change: RoleChange) =>
  change.turns
    ? 'its tools, contract, defaults, native options or later turns'
    : 'its tools, contract, defaults or native options';

export function changeLine(change: RoleChange, verdict: Verdict | null): string {
  const announced =
    verdict === null
      ? ''
      : verdict.unannounced.has(change.id)
        ? ' **no** |'
        : ` ${verdict.where.get(change.id)!.map(code).join(', ')} |`;
  if (change.kind === 'added') return `| \`${change.id}\` | new, ${change.to!.version} | added |${announced}`;
  if (change.kind === 'removed')
    return `| \`${change.id}\` | ${change.from!.version}, gone | removed |${announced}`;
  const version =
    change.from!.version === change.to!.version
      ? `${change.to!.version}, not raised`
      : `${change.from!.version} → ${change.to!.version}`;
  const what =
    change.examples.length === 0 ? outsideExamples(change) : change.examples.map(exampleName).join(', ');
  return `| \`${change.id}\` | ${version} | ${what} |${announced}`;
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

function detailsOf(
  result: CheckResult,
  changes: readonly RoleChange[] | null,
  verdict: Verdict | null,
): string | undefined {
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
    const head =
      verdict === null
        ? ['### What agents are told', '', '| Role | Version | What changed |', '| --- | --- | --- |']
        : [
            '### What agents are told',
            '',
            '| Role | Version | What changed | Announced in |',
            '| --- | --- | --- | --- |',
          ];
    const changesLeft = table(
      budget,
      head,
      changes.map((change) => changeLine(change, verdict)),
    );
    if (changesLeft > 0) left.push(plural(changesLeft, 'changed role', 'changed roles'));
  }
  if (verdict !== null && verdict.unannounced.size > 0) {
    const ask = `Announce each change with a line \`cast: <role>\` in an \`announce\` block of a changeset this change adds, such as \`cast: ${[...verdict.unannounced][0]}\`.`;
    if (budget.fits(ask)) budget.add(ask);
  }
  if (verdict !== null && verdict.unreadable.length + verdict.unknown.length > 0) {
    const lines = [
      ...verdict.unreadable.map(
        (entry) => `- ${code(entry.file)}, line ${entry.line}: ${markdown(entry.says)}`,
      ),
      ...verdict.unknown.map(
        (entry) =>
          `- ${code(entry.file)}, line ${entry.line}, announces \`${entry.role}\`, and no role of this project has that id.`,
      ),
    ];
    const leftOut = table(budget, ['### Changesets', ''], lines);
    if (leftOut > 0) left.push(plural(leftOut, 'changeset line', 'changeset lines'));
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
      const block = `**\`${change.id}\`, ${exampleName(example)}**\n\n${marks}diff\n${diff}\n${marks}`;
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
  return [
    finding.rule,
    role,
    finding.turn ?? '',
    finding.tool ?? finding.section ?? finding.description ?? finding.example ?? '',
  ]
    .filter((part) => part !== '')
    .join(':');
}

function toldMessage(change: RoleChange): string {
  if (change.kind === 'added')
    return `A new role: what its agent is told starts here, at version ${change.to!.version}.`;
  if (change.kind === 'removed') return 'The role is gone: no agent is told this any more.';
  const examples = change.examples.map(
    (example) =>
      `${example.turn === undefined ? '' : `the turn "${example.turn}", `}${example.name === NO_EXAMPLE ? 'its fixed text' : `"${example.name}"`}`,
  );
  return `What this role tells its agent changed${examples.length === 0 ? `: ${outsideExamples(change)}` : ` in ${examples.join(', ')}`}. Version ${change.from!.version === change.to!.version ? `${change.to!.version}, not raised` : `${change.from!.version} → ${change.to!.version}`}.`;
}

export function gateAnswer(
  project: Project,
  result: CheckResult,
  changes: readonly RoleChange[] | null,
  announcements: Announcements | null = null,
): GateAnswer {
  const root = real(project.root);
  const top = repositoryRoot(root) ?? root;
  const inRepository = (file: string): string | null => {
    const relative = path.relative(top, path.resolve(root, file));
    return relative === '' || relative.startsWith('..') || path.isAbsolute(relative)
      ? null
      : relative.split(path.sep).join('/');
  };
  const verdict = verdictOf(result, changes, announcements);
  const findingsAt = (level: 'error' | 'warning'): GateAnnotation[] =>
    result.roles.flatMap((role) => {
      const file = inRepository(role.file);
      if (file === null) return [];
      return role.findings
        .filter((each) => each.level === level)
        .map((finding) => {
          const line = finding.tool === undefined ? undefined : lineOf(root, role.file, finding.tool);
          return {
            file,
            ...(line === undefined ? {} : { line }),
            level,
            title: finding.rule,
            message: finding.says,
            id: idOf(finding, role.id),
          };
        });
    });
  const unannounced: GateAnnotation[] = [];
  const notices: GateAnnotation[] = [];
  for (const change of changes ?? []) {
    const file = inRepository(change.file);
    if (file === null) continue;
    if (verdict?.unannounced.has(change.id)) {
      unannounced.push({
        file,
        level: 'error',
        title: 'unannounced',
        message: `${toldMessage(change)} No changeset this change adds announces it: add the line cast: ${change.id} to an announce block in one.`,
        id: `unannounced:${change.id}`,
      });
      continue;
    }
    const where = verdict?.where.get(change.id);
    notices.push({
      file,
      level: 'notice',
      title: `told-${change.kind}`,
      message:
        where === undefined
          ? toldMessage(change)
          : `${toldMessage(change)} Announced in ${where.join(', ')}.`,
      id: `told-${change.kind}:${change.id}`,
    });
  }
  const unreadable: GateAnnotation[] = (verdict?.unreadable ?? []).map((entry) => ({
    file: entry.file,
    line: entry.line,
    level: 'error',
    title: 'announce-unreadable',
    message: entry.says,
    id: `announce-unreadable:${entry.file}:${entry.text}`,
  }));
  const unknown: GateAnnotation[] = (verdict?.unknown ?? []).map((entry) => ({
    file: entry.file,
    line: entry.line,
    level: 'notice',
    title: 'announce-unknown',
    message: `The line announces ${entry.role}, and no role of this project has that id, here or on the base: a typo, or a role of another project in this repository.`,
    id: `announce-unknown:${entry.file}:${entry.role}`,
  }));
  const annotations = [
    ...findingsAt('error'),
    ...unannounced,
    ...unreadable,
    ...findingsAt('warning'),
    ...notices,
    ...unknown,
  ];
  const details = detailsOf(result, changes, verdict);
  return {
    v: 1,
    ok: result.ok && (verdict === null || verdict.unannounced.size + verdict.unreadable.length === 0),
    summary: summaryOf(result, changes, verdict),
    ...(details === undefined ? {} : { details }),
    ...(annotations.length === 0
      ? {}
      : {
          annotations: annotations
            .slice(0, ANNOTATIONS_MOST)
            .map((each) => (each.id.length <= ID_MOST ? each : { ...each, id: each.id.slice(0, ID_MOST) })),
        }),
    tool: { name: 'cast', version: VERSION },
  };
}
