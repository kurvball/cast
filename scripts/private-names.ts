import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const RESERVED: ReadonlySet<string> = new Set([
  '2da6b8469bef50bac52c74a888801564739c60191cebcd404b00d23e11e4aeaf',
  '162094c4d87101ff5aca2e655c39a40744052b4e1deb3f100391d45946db0bec',
  '8ba17dab9c42da0746392aa175b0062d63efde4345c12baf5736673eda70277c',
  'dab15e9fc243cf5ffc4f386f770b97e2b716e334e05972eb96dda08d107e1c96',
  '8aa77e6c635e3e956c30f54c0761517ddf804837082a96341b22e5e180f9aab4',
]);
const WORD = /\w+/g;
const NO_COMMIT = /^0+$/;

export interface Text {
  where: string;
  text: string;
}

export interface Guard {
  root: string;
  reserved: ReadonlySet<string>;
  eventPath?: string;
  stdin?: () => string;
}

interface Said {
  code: number;
  out: string;
  err: string;
}

interface GitHubEvent {
  pull_request?: {
    title?: string;
    body?: string | null;
    head?: { ref?: string; sha?: string };
    base?: { sha?: string };
  };
  before?: string;
  after?: string;
}

export const hashOf = (word: string): string => createHash('sha256').update(word.toLowerCase()).digest('hex');

export function placesIn({ where, text }: Text, reserved: ReadonlySet<string>): string[] {
  return text
    .split('\n')
    .flatMap((line, i) =>
      [...line.matchAll(WORD)]
        .filter((match) => reserved.has(hashOf(match[0])))
        .map((match) => `${where}:${i + 1}:${match.index + 1}`),
    );
}

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
}

function trackedFiles(options: Guard): Text[] {
  return git(options.root, ['ls-files', '-z'])
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(options.root, file)))
    .flatMap((file) => {
      const text = readFileSync(join(options.root, file), 'utf8');
      const path = { where: `${file} (its path)`, text: file };
      return text.includes('\0') ? [path] : [path, { where: file, text }];
    });
}

export function commitsIn(root: string, range: string[]): Text[] {
  if (range.length === 0) return [];
  const fields = git(root, ['log', '--format=%h%x00%B%x00', ...range]).split('\0');
  const commits: Text[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const hash = (fields[i] ?? '').trim();
    if (hash !== '') commits.push({ where: `commit ${hash}`, text: fields[i + 1] ?? '' });
  }
  return commits;
}

export function rangeOf(from: string | undefined, to: string | undefined): string[] {
  if (!to || NO_COMMIT.test(to)) return [];
  if (!from || NO_COMMIT.test(from)) return ['-1', to];
  return [`${from}..${to}`];
}

function eventTexts(options: Guard): Text[] {
  if (!options.eventPath) throw new Error('--event reads GITHUB_EVENT_PATH, which GitHub Actions sets.');
  const event = JSON.parse(readFileSync(options.eventPath, 'utf8')) as GitHubEvent;
  const pr = event.pull_request;
  if (!pr) return commitsIn(options.root, rangeOf(event.before, event.after));
  return [
    { where: 'pull request title', text: pr.title ?? '' },
    { where: 'pull request body', text: pr.body ?? '' },
    { where: 'branch name', text: pr.head?.ref ?? '' },
    ...commitsIn(options.root, rangeOf(pr.base?.sha, pr.head?.sha)),
  ];
}

function verdict(texts: Text[], what: string, reserved: ReadonlySet<string>): Said {
  const found = texts.flatMap((text) => placesIn(text, reserved));
  if (found.length === 0) return { code: 0, out: `No reserved names in ${what}.\n`, err: '' };
  const lines = found.map((place) => `${place} uses a name reserved for a private project.`);
  const advice = 'Reword each with a neutral name. AGENTS.md says why some names are reserved.';
  return { code: 1, out: '', err: `${[...lines, '', advice].join('\n')}\n` };
}

const USAGE = [
  'Usage: node scripts/private-names.ts [--event | --commits <range> | --stdin]',
  '  With no option, it checks every tracked file and its path.',
  '  --event     the pull request title, body, branch and commits, or the pushed commits (in GitHub Actions)',
  '  --commits   the messages of the commits in a range, origin/main..HEAD by default',
  '  --stdin     the text given on standard input, such as a title and a body before they are sent',
].join('\n');

export function guard(args: string[], options: Guard): Said {
  const [mode, value] = args;
  if (mode === undefined) {
    const files = trackedFiles(options);
    return verdict(
      files,
      `${files.filter((file) => !file.where.endsWith('(its path)')).length} tracked files`,
      options.reserved,
    );
  }
  if (mode === '--event') {
    const texts = eventTexts(options);
    return verdict(
      texts,
      `${texts.length} titles, bodies, branch names and commit messages`,
      options.reserved,
    );
  }
  if (mode === '--commits') {
    const texts = commitsIn(options.root, [value ?? 'origin/main..HEAD']);
    return verdict(texts, `${texts.length} commit messages`, options.reserved);
  }
  if (mode === '--stdin' && options.stdin) {
    return verdict([{ where: 'stdin', text: options.stdin() }], 'the text given', options.reserved);
  }
  return { code: 2, out: '', err: `${USAGE}\n` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const said = guard(process.argv.slice(2), {
    root: ROOT,
    reserved: RESERVED,
    eventPath: process.env.GITHUB_EVENT_PATH,
    stdin: () => readFileSync(0, 'utf8'),
  });
  process.stdout.write(said.out);
  process.stderr.write(said.err);
  process.exitCode = said.code;
}
