import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RESERVED = new Set([
  '2da6b8469bef50bac52c74a888801564739c60191cebcd404b00d23e11e4aeaf',
  '162094c4d87101ff5aca2e655c39a40744052b4e1deb3f100391d45946db0bec',
  '8ba17dab9c42da0746392aa175b0062d63efde4345c12baf5736673eda70277c',
  'dab15e9fc243cf5ffc4f386f770b97e2b716e334e05972eb96dda08d107e1c96',
  '8aa77e6c635e3e956c30f54c0761517ddf804837082a96341b22e5e180f9aab4',
]);
const WORD = /\w+/g;
const NO_COMMIT = /^0+$/;
const seen = new Map<string, boolean>();

interface Text {
  where: string;
  text: string;
}

interface PullRequestEvent {
  pull_request?: {
    title?: string;
    body?: string | null;
    head?: { ref?: string; sha?: string };
    base?: { sha?: string };
  };
  before?: string;
  after?: string;
}

function reserved(word: string): boolean {
  const lower = word.toLowerCase();
  let hit = seen.get(lower);
  if (hit === undefined) {
    hit = RESERVED.has(createHash('sha256').update(lower).digest('hex'));
    seen.set(lower, hit);
  }
  return hit;
}

function columnsIn(line: string): number[] {
  return [...line.matchAll(WORD)].filter((match) => reserved(match[0])).map((match) => match.index + 1);
}

function placesIn({ where, text }: Text): string[] {
  return text.split('\n').flatMap((line, i) => columnsIn(line).map((column) => `${where}:${i + 1}:${column}`));
}

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

function trackedFiles(): string[] {
  const tracked = git(['ls-files', '-z'])
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(ROOT, file)));
  const found = tracked.flatMap((file) => {
    if (columnsIn(file).length > 0) return [`${file}: its path`];
    const text = readFileSync(join(ROOT, file), 'utf8');
    if (text.includes('\0')) return [];
    return placesIn({ where: file, text });
  });
  report(found, `${tracked.length} tracked files`);
  return found;
}

function commitsIn(range: string[]): Text[] {
  const log = git(['log', '--format=%h%x00%B%x00', ...range]);
  const fields = log.split('\0');
  const commits: Text[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const hash = (fields[i] ?? '').trim();
    if (hash !== '') commits.push({ where: `commit ${hash}`, text: fields[i + 1] ?? '' });
  }
  return commits;
}

function rangeOf(from: string | undefined, to: string | undefined): string[] {
  if (!to || NO_COMMIT.test(to)) return [];
  if (!from || NO_COMMIT.test(from)) return ['-1', to];
  return [`${from}..${to}`];
}

function eventTexts(): Text[] {
  const path = process.env.GITHUB_EVENT_PATH;
  if (!path) throw new Error('--event needs GITHUB_EVENT_PATH, which GitHub Actions sets.');
  const event = JSON.parse(readFileSync(path, 'utf8')) as PullRequestEvent;
  const pr = event.pull_request;
  if (pr) {
    return [
      { where: 'pull request title', text: pr.title ?? '' },
      { where: 'pull request body', text: pr.body ?? '' },
      { where: 'branch name', text: pr.head?.ref ?? '' },
      ...commitsIn(rangeOf(pr.base?.sha, pr.head?.sha)),
    ];
  }
  return commitsIn(rangeOf(event.before, event.after));
}

function report(found: string[], what: string): void {
  if (found.length === 0) {
    process.stdout.write(`No reserved names in ${what}.\n`);
    return;
  }
  process.stderr.write(
    [
      ...found.map((place) => `${place} uses a name reserved for a private project.`),
      '',
      'Reword each with a neutral name. AGENTS.md says why some names are reserved.',
      '',
    ].join('\n'),
  );
}

function check(args: string[]): number {
  if (args[0] === '--event') {
    const texts = eventTexts();
    const found = texts.flatMap(placesIn);
    report(found, `${texts.length} titles, bodies, branch names and commit messages`);
    return found.length > 0 ? 1 : 0;
  }
  if (args[0] === '--commits') {
    const texts = commitsIn([args[1] ?? 'origin/main..HEAD']);
    const found = texts.flatMap(placesIn);
    report(found, `${texts.length} commit messages`);
    return found.length > 0 ? 1 : 0;
  }
  if (args[0] === '--stdin') {
    const found = placesIn({ where: 'stdin', text: readFileSync(0, 'utf8') });
    report(found, 'the text given');
    return found.length > 0 ? 1 : 0;
  }
  if (args.length > 0) {
    process.stderr.write(
      'Usage: private-names.ts [--event | --commits <range> | --stdin]\n  With no option, it checks every tracked file and path.\n',
    );
    return 2;
  }
  return trackedFiles().length > 0 ? 1 : 0;
}

process.exit(check(process.argv.slice(2)));
