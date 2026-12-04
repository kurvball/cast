import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fenceCloses, fenceOpens, type Fence } from '../src/announce.ts';

const VERSION_HEADING = /^## (\d+\.\d+\.\d+(?:-[\w.]+)?)$/;
const HEADING = /^## /;
const DATED = /^_Released \d{4}-\d{2}-\d{2}\._$/;

export interface Tidied {
  text: string;
  moved: string[];
}

function isIntro(line: string): boolean {
  return line.trim() !== '' && !/^\s/.test(line) && !line.startsWith('#') && !line.startsWith('-');
}

function placed(lines: string[]): string[] {
  const title = lines[0] ?? '# Changelog';
  const rest = lines.slice(1);
  const intro = rest.findIndex(isIntro);
  const later = rest.findIndex((line, i) => i > intro && HEADING.test(line));
  if (intro === -1 || !rest.slice(0, intro).some((line) => VERSION_HEADING.test(line))) return lines;
  const firstOld = later === -1 ? rest.length : later;
  const trim = (block: string[]) => block.join('\n').trim();
  const blocks = [trim(rest.slice(intro, firstOld)), trim(rest.slice(0, intro)), trim(rest.slice(firstOld))];
  return [title, '', ...blocks.filter(Boolean).join('\n\n').split('\n')];
}

const COMMIT = /^- [0-9a-f]{7,40}: /;
const ENDS_AN_ENTRY = /^(#{1,6} |- )/;
const ENTRY = /^- (?:[0-9a-f]{7,40}: )?/;

function blockEnd(lines: readonly string[], from: number, fence: Fence): number {
  for (let i = from + 1; i < lines.length; i += 1) {
    if (fenceCloses(lines[i]!, fence)) return i;
    if (ENDS_AN_ENTRY.test(lines[i]!)) return -1;
  }
  return -1;
}

function isNew(lines: readonly string[], at: number): boolean {
  if (!VERSION_HEADING.test(lines[at]!)) return false;
  const next = lines.slice(at + 1).find((line) => line.trim() !== '');
  return next === undefined || !DATED.test(next);
}

function cleaned(lines: readonly string[]): string[] {
  const out: string[] = [];
  let ours = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (HEADING.test(line)) ours = isNew(lines, i);
    if (!ours) {
      out.push(line);
      continue;
    }
    const entry = ENTRY.exec(line)?.[0] ?? '';
    const fence = fenceOpens(line.slice(entry.length));
    const end = fence === null ? -1 : blockEnd(lines, i, fence);
    if (fence !== null && end !== -1) {
      const next = lines.findIndex((later, at) => at > end && later.trim() !== '');
      if (fence.info !== 'announce') {
        out.push(line.replace(COMMIT, '- '), ...lines.slice(i + 1, end + 1));
        i = end;
      } else if (entry !== '' && next !== -1 && /^\s/.test(lines[next]!)) {
        out.push(`- ${lines[next]!.trim()}`);
        i = next;
      } else if (entry !== '') {
        i = next === -1 ? end : next - 1;
      } else {
        while (out.at(-1)?.trim() === '') out.pop();
        i = end;
      }
      continue;
    }
    out.push(/^\s+$/.test(line) ? '' : line.replace(COMMIT, '- '));
  }
  return out;
}

export function tidyChangelog(text: string, today: string): Tidied {
  const lines = cleaned(placed(text.replace(/\n+$/, '').split('\n')));
  const moved: string[] = [];
  const out: string[] = [];
  lines.forEach((line, i) => {
    out.push(line);
    const version = VERSION_HEADING.exec(line)?.[1];
    if (!version) return;
    const next = lines.slice(i + 1).find((later) => later.trim() !== '');
    if (next && DATED.test(next)) return;
    moved.push(version);
    out.push('', `_Released ${today}._`);
  });
  const tidied = `${out.join('\n')}\n`;
  return { text: moved.length > 0 || tidied !== `${text.replace(/\n+$/, '')}\n` ? tidied : text, moved };
}

export function changelogSection(text: string, version: string): string | null {
  const lines = text.split('\n');
  const start = lines.findIndex(
    (line) => line === `## [${version}]` || line.startsWith(`## [${version}] `) || line === `## ${version}`,
  );
  if (start === -1) return null;
  const end = lines.findIndex((line, i) => i > start && HEADING.test(line));
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .filter((line) => !DATED.test(line))
    .join('\n')
    .trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = fileURLToPath(new URL('../CHANGELOG.md', import.meta.url));
  const today = new Date().toISOString().slice(0, 10);
  const tidied = tidyChangelog(readFileSync(file, 'utf8'), today);
  writeFileSync(file, tidied.text);
  process.stdout.write(
    tidied.moved.length > 0
      ? `CHANGELOG.md: ${tidied.moved.join(', ')} dated ${today}, below the introduction.\n`
      : 'CHANGELOG.md: nothing new to place.\n',
  );
}
