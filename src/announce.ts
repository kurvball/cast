import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { CastError } from './errors.ts';

export interface Announced {
  readonly role: string;
  readonly why: string;
  readonly file: string;
  readonly line: number;
}

export interface Unreadable {
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly says: string;
}

export interface Announcements {
  readonly changesets: readonly string[];
  readonly announced: readonly Announced[];
  readonly unreadable: readonly Unreadable[];
}

export const CHANGESETS = '.changeset';
const NOT_A_CHANGESET = new Set(['README.md']);
const BACKTICK_FENCE = /^(`{3,})([^`]*)$/;
const TILDE_FENCE = /^(~{3,})(.*)$/;
const TARGET = /^([a-z][a-z0-9-]*):\s*(.*)$/;
const OWN_WHY = /^(.*?)\s+—(?:\s+(.*))?$/;
const ROLE_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const QUOTED_MOST = 120;

const quoted = (text: string): string =>
  `“${text.length <= QUOTED_MOST ? text : `${text.slice(0, QUOTED_MOST - 1)}…`}”`;

const isAChangeset = (name: string): boolean => name.endsWith('.md') && !NOT_A_CHANGESET.has(name);

export function changesetsAt(top: string): boolean {
  try {
    return statSync(path.join(top, CHANGESETS)).isDirectory();
  } catch {
    return false;
  }
}

export function addedChangesets(top: string, base: string): string[] {
  const now = readdirSync(path.join(top, CHANGESETS), { withFileTypes: true })
    .filter((entry) => entry.isFile() && isAChangeset(entry.name))
    .map((entry) => entry.name);
  let listed: string;
  try {
    listed = execFileSync('git', ['ls-tree', '-z', '--name-only', base, '--', `${CHANGESETS}/`], {
      cwd: top,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const said = (error as { stderr?: string }).stderr?.trim() || String(error);
    throw new CastError('usage', `git couldn't list the changesets on the base: ${said}`);
  }
  const before = new Set(
    listed
      .split('\0')
      .filter(Boolean)
      .map((file) => path.posix.basename(file)),
  );
  return now
    .filter((name) => !before.has(name))
    .sort()
    .map((name) => `${CHANGESETS}/${name}`);
}

export interface Fence {
  readonly marks: string;
  readonly info: string;
}

export function fenceOpens(line: string): Fence | null {
  const trimmed = line.trim();
  const opened = BACKTICK_FENCE.exec(trimmed) ?? TILDE_FENCE.exec(trimmed);
  if (!opened) return null;
  return { marks: opened[1]!, info: opened[2]!.trim().split(/\s+/)[0] ?? '' };
}

export function fenceCloses(line: string, fence: Fence): boolean {
  const trimmed = line.trim();
  return trimmed.length >= fence.marks.length && [...trimmed].every((mark) => mark === fence.marks[0]);
}

function bodyStart(lines: readonly string[]): number {
  if (lines[0]?.trim() !== '---') return 0;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  return end === -1 ? lines.length : end + 1;
}

export function announcedIn(
  text: string,
  file: string,
): { announced: Announced[]; unreadable: Unreadable[] } {
  const lines = text.split(/\r?\n/);
  const prose: string[] = [];
  const entries: { text: string; line: number }[] = [];
  let open: Fence | null = null;
  let openedAt = 0;
  for (let i = bodyStart(lines); i < lines.length; i += 1) {
    const line = lines[i]!.trim();
    if (open !== null) {
      if (fenceCloses(line, open)) open = null;
      else if (open.info === 'announce') entries.push({ text: line, line: i + 1 });
      continue;
    }
    open = fenceOpens(line);
    openedAt = i + 1;
    if (open === null) prose.push(line);
  }
  const first = prose.findIndex((line) => line !== '');
  const end = prose.findIndex((line, i) => i > first && line === '');
  const summary =
    first === -1
      ? ''
      : prose
          .slice(first, end === -1 ? undefined : end)
          .join(' ')
          .trim();
  const announced: Announced[] = [];
  const unreadable: Unreadable[] = [];
  for (const entry of entries) {
    const refuse = (says: string) => unreadable.push({ file, line: entry.line, text: entry.text, says });
    if (entry.text === '' || entry.text.startsWith('#')) continue;
    const target = TARGET.exec(entry.text);
    if (!target) {
      refuse(
        `Cast can't read ${quoted(entry.text)}: write each line as <tool>: <target>, such as cast: <role>.`,
      );
      continue;
    }
    if (target[1] !== 'cast') continue;
    const own = OWN_WHY.exec(target[2]!);
    const role = (own ? own[1]! : target[2]!).trim();
    const why = own?.[2]?.trim() || summary;
    if (role === '') refuse('The line names no role after cast:.');
    else if (!ROLE_ID.test(role))
      refuse(`${quoted(role)} isn't a role's id: lowercase words joined by hyphens.`);
    else if (why === '')
      refuse(
        `The line announces ${role} with no why: give the changeset a summary, or end the line with — and why.`,
      );
    else announced.push({ role, why, file, line: entry.line });
  }
  if (open?.info === 'announce')
    unreadable.push({
      file,
      line: openedAt,
      text: lines[openedAt - 1]!.trim(),
      says: 'The announce block that opens here never closes: end it with the same fence.',
    });
  return { announced, unreadable };
}

export function announcementsSince(top: string, base: string): Announcements {
  const changesets = addedChangesets(top, base);
  const announced: Announced[] = [];
  const unreadable: Unreadable[] = [];
  for (const file of changesets) {
    let text: string;
    try {
      text = readFileSync(path.join(top, file), 'utf8');
    } catch (error) {
      throw new CastError('usage', `Cast couldn't read the changeset ${file}: ${(error as Error).message}`);
    }
    const read = announcedIn(text, file);
    announced.push(...read.announced);
    unreadable.push(...read.unreadable);
  }
  return { changesets, announced, unreadable };
}
