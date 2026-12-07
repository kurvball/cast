import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { changelogSection } from './changelog.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DRY = process.argv.includes('--dry-run');
const MAIN = process.env.RELEASE_MAIN_BRANCH || 'main';

interface Manifest {
  name: string;
  version: string;
  private?: boolean;
}

function attempt(command: string, args: string[], cwd: string = ROOT) {
  return spawnSync(command, args, { cwd, encoding: 'utf8' });
}

export function run(
  command: string,
  args: string[],
  options: { quiet?: boolean; cwd?: string } = {},
): string {
  const done = attempt(command, args, options.cwd);
  if (done.status !== 0) {
    const said = done.error?.message ?? `${done.stderr ?? ''}${done.stdout ?? ''}`;
    throw new Error(`${command} ${args.join(' ')} failed:\n${said}`);
  }
  if (!options.quiet) {
    if (done.stderr?.trim()) process.stderr.write(done.stderr);
    if (done.stdout.trim()) process.stdout.write(done.stdout);
  }
  return done.stdout.trim();
}

function act(command: string, args: string[]): void {
  if (DRY) process.stdout.write(`would run: ${command} ${args.join(' ')}\n`);
  else run(command, args);
}

const succeeds = (command: string, args: string[]): boolean => attempt(command, args).status === 0;

function tagState(tag: string): 'none' | 'here' | 'elsewhere' {
  attempt('git', ['fetch', '--quiet', 'origin', `refs/tags/${tag}:refs/tags/${tag}`]);
  if (!succeeds('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])) return 'none';
  return succeeds('git', ['merge-base', '--is-ancestor', tag, 'HEAD']) ? 'here' : 'elsewhere';
}

export function previousTag(tag: string): string | null {
  const done = attempt('git', [
    'describe',
    '--tags',
    '--abbrev=0',
    '--match',
    'v[0-9]*',
    '--exclude',
    tag,
    'HEAD',
  ]);
  return done.status === 0 ? done.stdout.trim() : null;
}

export function toldDiffSince(previous: string, project: string = join(ROOT, 'examples')): string | null {
  const said = attempt(
    process.execPath,
    [
      '--import',
      pathToFileURL(join(ROOT, 'scripts', 'self-import.ts')).href,
      join(ROOT, 'src', 'cli.ts'),
      'diff',
      '--since',
      previous,
    ],
    project,
  );
  if (said.status === 0) return said.stdout;
  process.stdout.write(
    `The told diff since ${previous} failed, so the release goes without it:\n${said.stderr}${said.stdout}\n`,
  );
  return null;
}

export function recordRelease(file: string | undefined, packageName: string, tag: string | null): void {
  if (!file) return;
  appendFileSync(file, tag ? `${JSON.stringify({ type: 'git-tag', tag, packageName })}\n` : '');
}

export function branchOf(): string {
  return process.env.GITHUB_REF_NAME || run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { quiet: true });
}

export function releasable(branch: string, main: string = MAIN): boolean {
  return branch === main || branch.startsWith('release/');
}

export const TRUSTED_PUBLISHING_NPM = '11.5.1';

export function publishesTrusted(npmVersion: string): boolean {
  const have = npmVersion.trim().split('.').map(Number);
  const need = TRUSTED_PUBLISHING_NPM.split('.').map(Number);
  const first = need.findIndex((part, index) => (have[index] ?? 0) !== part);
  return first === -1 || (have[first] ?? 0) > need[first]!;
}

export function publishArgs(tarball: string, distTag: string): string[] {
  return ['publish', tarball, '--tag', distTag, '--access', 'public', '--provenance'];
}

export function distTagOf(branch: string, version: string, main: string = MAIN): string {
  return branch === main ? 'latest' : `release-${version.split('.')[0]}.x`;
}

function release(): void {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Manifest;
  const tag = `v${manifest.version}`;
  const npm = process.env.NPM_PUBLISH === 'true';
  if (npm && manifest.private) {
    throw new Error('NPM_PUBLISH is on, but package.json says "private": true: take it out to publish.');
  }
  if (npm) {
    const npmVersion = run('npm', ['--version'], { quiet: true });
    if (!publishesTrusted(npmVersion)) {
      throw new Error(
        `npm ${npmVersion} can't publish through trusted publishing: it needs ${TRUSTED_PUBLISHING_NPM} or later, which Node 24 ships.`,
      );
    }
  }
  const state = tagState(tag);
  if (state === 'elsewhere') {
    throw new Error(
      `${tag} already exists on another line, so this branch can't release ${manifest.version}: give it the next version with a changeset.`,
    );
  }
  const notes = changelogSection(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), manifest.version);
  if (!notes) throw new Error(`CHANGELOG.md has no section for ${manifest.version}.`);
  const branch = branchOf();
  if (!releasable(branch)) {
    throw new Error(
      `${branch} isn't ${MAIN} or a release/ line: only those release, once their Version Packages pull request is merged.`,
    );
  }
  const released = succeeds('gh', ['release', 'view', tag]);
  const published =
    !npm ||
    attempt('npm', ['view', `${manifest.name}@${manifest.version}`, 'version']).stdout?.trim() ===
      manifest.version;
  if (state === 'here' && released && published) {
    recordRelease(process.env.CHANGESETS_OUTPUT, manifest.name, null);
    process.stdout.write(`${tag} is already released: nothing to do.\n`);
    return;
  }
  const work = mkdtempSync(join(tmpdir(), 'cast-release-'));
  try {
    run('pnpm', ['pack', '--pack-destination', work], { quiet: true });
    const tarball = join(
      work,
      readdirSync(work).find((file) => file.endsWith('.tgz'))!,
    );
    const notesFile = join(work, 'notes.md');
    writeFileSync(notesFile, `${notes}\n`);
    if (state === 'none') {
      act('git', ['tag', '-a', tag, '-m', `${manifest.name} ${manifest.version}`]);
      act('git', ['push', 'origin', `refs/tags/${tag}`]);
    }
    if (!released) {
      const previous = previousTag(tag);
      const told = previous === null ? null : toldDiffSince(previous);
      const toldFile = join(work, 'told-diff.md');
      if (told !== null) writeFileSync(toldFile, told);
      const flags = [
        '--title',
        tag,
        '--notes-file',
        notesFile,
        '--verify-tag',
        `--latest=${branch === MAIN}`,
      ];
      act('gh', ['release', 'create', tag, tarball, ...(told === null ? [] : [toldFile]), ...flags]);
    }
    if (npm && !published) {
      act('npm', publishArgs(tarball, distTagOf(branch, manifest.version)));
    }
    if (!npm)
      process.stdout.write('npm: off (set the repository variable NPM_PUBLISH to true to publish).\n');
    if (!DRY) recordRelease(process.env.CHANGESETS_OUTPUT, manifest.name, tag);
    process.stdout.write(`${DRY ? 'Would release' : 'Released'} ${tag}.\n`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) release();
