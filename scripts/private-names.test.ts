import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { guard, hashOf, placesIn, rangeOf } from './private-names.ts';

const RESERVED = new Set([hashOf('quokka')]);
const folders: string[] = [];

function repository(files: Record<string, string>, message: string): string {
  const root = mkdtempSync(join(tmpdir(), 'cast-names-'));
  folders.push(root);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
  git('init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text);
  git('add', '-A');
  git('commit', '-q', '-m', 'A first commit');
  writeFileSync(join(root, 'later.md'), 'later\n');
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return root;
}

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('the private-names guard', () => {
  it('finds a reserved word in any case, by line and column, and only whole words', () => {
    expect(placesIn({ where: 'a.md', text: 'fine\nthe Quokka harness\nquokkas' }, RESERVED)).toEqual([
      'a.md:2:5',
    ]);
  });

  it('checks every tracked file and path', () => {
    const root = repository({ 'quokka.md': 'clean\n', 'b.md': 'a QUOKKA\n' }, 'Clean');
    const said = guard([], { root, reserved: RESERVED });
    expect(said.code).toBe(1);
    expect(said.err).toContain('quokka.md (its path):1:1 uses a name reserved');
    expect(said.err).toContain('b.md:1:3 uses a name reserved');
    expect(said.err).not.toMatch(/quokka uses/i);
  });

  it('checks the title, body, branch and commits of a pull request event', () => {
    const root = repository({ 'a.md': 'clean\n' }, 'Rename the quokka module');
    const [base, head] = ['HEAD~1', 'HEAD'].map((ref) =>
      execFileSync('git', ['rev-parse', ref], { cwd: root, encoding: 'utf8' }).trim(),
    );
    const eventPath = join(root, 'event.json');
    const pullRequest = {
      title: 'A quokka title',
      body: 'Line one\nline two names quokka',
      head: { ref: 'quokka/branch', sha: head },
      base: { sha: base },
    };
    writeFileSync(eventPath, JSON.stringify({ pull_request: pullRequest }));
    const said = guard(['--event'], { root, reserved: RESERVED, eventPath });
    expect(said.code).toBe(1);
    expect(said.err).toContain('pull request title:1:3');
    expect(said.err).toContain('pull request body:2:16');
    expect(said.err).toContain('branch name:1:1');
    expect(said.err).toMatch(/commit [0-9a-f]+:1:12/);
  });

  it('checks the pushed commits of a push event', () => {
    const root = repository({ 'a.md': 'clean\n' }, 'Clean message');
    const eventPath = join(root, 'event.json');
    const after = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    writeFileSync(eventPath, JSON.stringify({ before: '0'.repeat(40), after }));
    expect(guard(['--event'], { root, reserved: RESERVED, eventPath })).toMatchObject({ code: 0 });
  });

  it('checks text given on standard input', () => {
    const said = guard(['--stdin'], { root: '.', reserved: RESERVED, stdin: () => 'a quokka' });
    expect(said.code).toBe(1);
    expect(guard(['--stdin'], { root: '.', reserved: RESERVED, stdin: () => 'clean' }).code).toBe(0);
  });

  it('reads a range from two commits, a new branch, or nothing', () => {
    expect(rangeOf('a', 'b')).toEqual(['a..b']);
    expect(rangeOf('0'.repeat(40), 'b')).toEqual(['-1', 'b']);
    expect(rangeOf('a', '0'.repeat(40))).toEqual([]);
  });

  it('refuses an option it does not know', () => {
    expect(guard(['--nope'], { root: '.', reserved: RESERVED }).code).toBe(2);
  });
});
