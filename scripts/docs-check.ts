import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CONTENT = join(ROOT, 'docs', 'src', 'content', 'docs');
export const TYPES = [
  'overview',
  'get-started',
  'tutorial',
  'concepts',
  'guides',
  'recipes',
  'reference',
  'examples',
  'upgrade',
  'changelog',
];

const PROSE: [RegExp, string][] = [
  [/\bwe\b/i, 'says "we": address the reader as "you"'],
  [/\blet['’]s\b/i, 'says "let\'s"'],
  [/\byou should\b/i, 'says "you should": give the instruction, with its reason'],
  [/\blike so\b/i, 'says "like so": say what the block does in a full sentence'],
  [/!(?=\s|$)/, 'ends a sentence with "!"'],
];
const LINK_TEXT = /\[(here|click here|this page|read more|link|this)\]\(/i;

export interface Problem {
  file: string;
  line: number;
  says: string;
}

function frontmatter(text: string): Record<string, string> | null {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return null;
  return Object.fromEntries(
    match[1]!
      .split('\n')
      .map((line) => /^([A-Za-z]+):\s*(.*)$/.exec(line))
      .filter((found): found is RegExpExecArray => found !== null)
      .map((found) => [found[1]!, found[2]!]),
  );
}

export function checkPage(file: string, text: string): Problem[] {
  const problems: Problem[] = [];
  const add = (line: number, says: string) => problems.push({ file, line, says });
  const meta = frontmatter(text);
  if (!meta)
    return [{ file, line: 1, says: 'has no frontmatter: give it a title, a description and a type' }];
  if (!meta.title) add(1, 'has no title');
  if (!meta.description) add(1, 'has no description, which feeds search, link previews and llms.txt');
  if (!meta.type || !TYPES.includes(meta.type))
    add(1, `has no type, or one that isn't a page type: ${TYPES.join(', ')}`);
  const lines = text.split('\n');
  const start =
    text.indexOf('\n---\n') === -1 ? 0 : text.slice(0, text.indexOf('\n---\n') + 4).split('\n').length;
  let fenced = false;
  let previous = '';
  lines.forEach((line, i) => {
    if (i < start) return;
    const at = i + 1;
    const fence = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      if (!fenced) {
        if (!/title=/.test(line))
          add(at, 'has a code block without a title: give it the file name, or "Terminal" for commands');
        if (!/[.:]$/.test(previous.trim()) || /like so:?$/i.test(previous.trim())) {
          add(at, 'has a code block with no full sentence before it');
        }
      }
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    if (/^\s*`<[A-Z]/.test(line))
      add(at, 'has a component behind a backtick, which shows as text: start the line with <');
    if (line.trim() !== '') previous = line;
    if (/^\s*(import |<|\||#)/.test(line)) return;
    const prose = line.replace(/`[^`]*`/g, '').replace(/\]\([^)]*\)/g, ']');
    for (const [pattern, says] of PROSE) if (pattern.test(prose)) add(at, says);
    if (LINK_TEXT.test(line)) add(at, 'has link text that doesn\'t say where it goes, such as "here"');
  });
  return problems;
}

function pages(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return pages(path);
    return /\.mdx?$/.test(entry.name) ? [path] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = pages(CONTENT);
  const problems = files.flatMap((file) => checkPage(relative(ROOT, file), readFileSync(file, 'utf8')));
  if (problems.length > 0) {
    process.stderr.write(
      `${problems.map((problem) => `${problem.file}:${problem.line} ${problem.says}.`).join('\n')}\n`,
    );
    process.stderr.write(
      `\n${problems.length} problems in the docs. docs/STYLE.md says how Cast's docs are written.\n`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(`The docs follow the standard: ${files.length} pages checked.\n`);
  }
}
