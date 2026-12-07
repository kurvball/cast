import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { changelogSection, tidyChangelog } from './changelog.ts';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  distTagOf,
  previousTag,
  publishArgs,
  publishesTrusted,
  recordRelease,
  releasable,
  run,
  toldDiffSince,
} from './release.ts';

const KEPT = [
  '# Changelog',
  '',
  'Every change a user would notice is written down here, newest first.',
  '',
  '## [1.0.1] - 2026-12-03',
  '',
  '### Fixed',
  '',
  '- The drive starts first.',
  '',
  '## [1.0.0] - 2026-12-03',
  '',
  '- The first release.',
  '',
].join('\n');

const versioned = KEPT.replace(
  '# Changelog\n',
  '# Changelog\n\n## 1.1.0\n\n### Minor Changes\n\n- abc1234: A new command.\n\n### Patch Changes\n\n- def5678: A fix.\n',
);

describe('the changelog after changeset version', () => {
  it('moves the new version below the introduction, dated, and leaves the history alone', () => {
    const tidied = tidyChangelog(versioned, '2026-12-04');
    expect(tidied.moved).toEqual(['1.1.0']);
    expect(tidied.text).toBe(
      [
        '# Changelog',
        '',
        'Every change a user would notice is written down here, newest first.',
        '',
        '## 1.1.0',
        '',
        '_Released 2026-12-04._',
        '',
        '### Minor Changes',
        '',
        '- A new command.',
        '',
        '### Patch Changes',
        '',
        '- A fix.',
        '',
        '## [1.0.1] - 2026-12-03',
        '',
        '### Fixed',
        '',
        '- The drive starts first.',
        '',
        '## [1.0.0] - 2026-12-03',
        '',
        '- The first release.',
        '',
      ].join('\n'),
    );
  });

  it('keeps every paragraph of a changeset in its entry', () => {
    const long = KEPT.replace(
      '# Changelog\n',
      '# Changelog\n\n## 1.0.2\n\n### Patch Changes\n\n- abc1234: A fix.\n  \n  Its second paragraph, indented.\n',
    );
    const tidied = tidyChangelog(long, '2026-12-04').text;
    expect(changelogSection(tidied, '1.0.2')).toBe(
      '### Patch Changes\n\n- A fix.\n\n  Its second paragraph, indented.',
    );
    expect(tidied.indexOf('Every change a user')).toBeLessThan(tidied.indexOf('## 1.0.2'));
  });

  it('dates a version once, however often it runs', () => {
    const once = tidyChangelog(versioned, '2026-12-04').text;
    expect(tidyChangelog(once, '2026-12-05').text).toBe(once);
  });

  it('dates the next release too, which Changesets writes just above the last', () => {
    const first = tidyChangelog(versioned, '2026-12-04').text;
    const next = first.replace(
      '## 1.1.0\n',
      '## 1.1.1\n\n### Patch Changes\n\n- 9abcdef: Another fix.\n\n## 1.1.0\n',
    );
    const tidied = tidyChangelog(next, '2026-12-05');
    expect(tidied.moved).toEqual(['1.1.1']);
    expect(tidied.text).toContain('## 1.1.1\n\n_Released 2026-12-05._\n\n### Patch Changes');
    expect(tidied.text).toContain('## 1.1.0\n\n_Released 2026-12-04._');
    const order = ['Every change a user', '## 1.1.1', '## 1.1.0', '## [1.0.1]'].map((mark) =>
      tidied.text.indexOf(mark),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('drops the commit Changesets puts before each entry, only in its own sections', () => {
    const kept = KEPT.replace('- The first release.', '- abc1234: a hash a person wrote.');
    const text = kept.replace(
      '# Changelog\n',
      '# Changelog\n\n## 1.1.0\n\n### Patch Changes\n\n- 0123456789abcdef: A fix.\n',
    );
    const tidied = tidyChangelog(text, '2026-12-04').text;
    expect(changelogSection(tidied, '1.1.0')).toBe('### Patch Changes\n\n- A fix.');
    expect(tidied).toContain('- abc1234: a hash a person wrote.');
  });

  it('drops the announce blocks, which are for tools, from the new version only', () => {
    const older = [
      '## 1.0.0',
      '',
      '_Released 2026-12-01._',
      '',
      '- 1234567: Kept by hand.',
      '',
      '  ```announce',
      '  cast: kept-by-hand',
      '  ```',
      '',
    ].join('\n');
    const text = [
      '# Changelog',
      '',
      '## 1.1.0',
      '',
      '### Patch Changes',
      '',
      '- abc1234: The greeter says hello.',
      '',
      '  ```announce',
      '  cast: greeter',
      '  ```',
      '',
      '- def5678: The answerer answers in French.',
      '',
      '  ~~~~announce title="for tools"',
      '  cast: answerer — it speaks French now',
      '  ```',
      '  ~~~~',
      '',
      '  A changeset shows its block:',
      '',
      '  ````md',
      '  ```announce',
      '  cast: notes',
      '  ```',
      '  ````',
      '',
      'Every change a user would notice is written down here, newest first.',
      '',
      older,
    ].join('\n');
    const tidied = tidyChangelog(text, '2026-12-04').text;
    expect(changelogSection(tidied, '1.1.0')).toBe(
      [
        '### Patch Changes',
        '',
        '- The greeter says hello.',
        '',
        '- The answerer answers in French.',
        '',
        '  A changeset shows its block:',
        '',
        '  ````md',
        '  ```announce',
        '  cast: notes',
        '  ```',
        '  ````',
      ].join('\n'),
    );
    expect(tidied).toContain(older);
  });

  it('drops a block that starts an entry, and keeps the words after it as the entry', () => {
    const text = [
      '# Changelog',
      '',
      '## 1.1.0',
      '',
      '### Patch Changes',
      '',
      '- abc1234: ```announce',
      '  cast: notes — shorter',
      '  ```',
      '- def5678: ```announce',
      '  cast: greeter — friendlier',
      '  ```',
      '',
      '  The greeter is friendlier.',
      '',
      'Every change a user would notice is written down here, newest first.',
      '',
    ].join('\n');
    expect(changelogSection(tidyChangelog(text, '2026-12-04').text, '1.1.0')).toBe(
      '### Patch Changes\n\n- The greeter is friendlier.',
    );
  });

  it('keeps a fence that never closes, and everything after it', () => {
    const text = [
      '# Changelog',
      '',
      '## 1.1.0',
      '',
      '### Patch Changes',
      '',
      '- abc1234: A fix.',
      '',
      '  ```announce',
      '  cast: greeter',
      '',
      '- def5678: Another fix.',
      '',
      'Every change a user would notice is written down here, newest first.',
      '',
      '## 1.0.0',
      '',
      '_Released 2026-12-01._',
      '',
      '- The first release.',
      '',
    ].join('\n');
    const tidied = tidyChangelog(text, '2026-12-04').text;
    expect(changelogSection(tidied, '1.1.0')).toBe(
      '### Patch Changes\n\n- A fix.\n\n  ```announce\n  cast: greeter\n\n- Another fix.',
    );
    expect(changelogSection(tidied, '1.0.0')).toBe('- The first release.');
  });

  it('changes nothing when no version came in', () => {
    expect(tidyChangelog(KEPT, '2026-12-04')).toEqual({ text: KEPT, moved: [] });
  });

  it('gives a version its section, as the release notes', () => {
    const tidied = tidyChangelog(versioned, '2026-12-04').text;
    expect(changelogSection(tidied, '1.1.0')).toBe(
      '### Minor Changes\n\n- A new command.\n\n### Patch Changes\n\n- A fix.',
    );
    expect(changelogSection(tidied, '1.0.0')).toBe('- The first release.');
    expect(changelogSection(tidied, '0.9.0')).toBeNull();
  });
});

describe('what the release tells the Changesets action', () => {
  it('writes a git-tag event for a release, and an empty file when there was none', () => {
    const folder = mkdtempSync(join(tmpdir(), 'cast-release-test-'));
    recordRelease(join(folder, 'none.jsonl'), '@kurvball/cast', null);
    expect(readFileSync(join(folder, 'none.jsonl'), 'utf8')).toBe('');
    recordRelease(join(folder, 'one.jsonl'), '@kurvball/cast', 'v1.0.2');
    expect(JSON.parse(readFileSync(join(folder, 'one.jsonl'), 'utf8'))).toEqual({
      type: 'git-tag',
      tag: 'v1.0.2',
      packageName: '@kurvball/cast',
    });
  });
});

describe("a release's npm dist-tag", () => {
  it('is latest from main, and a name npm can’t read as a version range from a release branch', () => {
    expect(distTagOf('main', '1.2.0')).toBe('latest');
    expect(distTagOf('release/1.x', '1.0.3')).toBe('release-1.x');
  });
});

describe('the npm publish', () => {
  it('publishes the tarball in public, with provenance, under its dist-tag', () => {
    expect(publishArgs('kurvball-cast-1.9.0.tgz', 'latest')).toEqual([
      'publish',
      'kurvball-cast-1.9.0.tgz',
      '--tag',
      'latest',
      '--access',
      'public',
      '--provenance',
    ]);
  });

  it('needs an npm that publishes through trusted publishing, 11.5.1 or later', () => {
    expect(publishesTrusted('11.5.1')).toBe(true);
    expect(publishesTrusted('11.6.0\n')).toBe(true);
    expect(publishesTrusted('12.0.0')).toBe(true);
    expect(publishesTrusted('11.10.0')).toBe(true);
    expect(publishesTrusted('11.5.0')).toBe(false);
    expect(publishesTrusted('11.3.0')).toBe(false);
    expect(publishesTrusted('10.9.2')).toBe(false);
  });
});

describe('a command the release runs', () => {
  const said = [
    '-e',
    "process.stderr.write('npm notice Publishing to the registry\\n'); process.stdout.write('+ @acme/pkg@1.0.0\\n')",
  ];

  function heard(quiet: boolean) {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const returned = run(process.execPath, said, { quiet });
      return {
        returned,
        out: out.mock.calls.map(([text]) => text),
        err: err.mock.calls.map(([text]) => text),
      };
    } finally {
      out.mockRestore();
      err.mockRestore();
    }
  }

  it('shows what it said on stderr too, where npm says its notices, and returns its stdout', () => {
    expect(heard(false)).toEqual({
      returned: '+ @acme/pkg@1.0.0',
      out: ['+ @acme/pkg@1.0.0\n'],
      err: ['npm notice Publishing to the registry\n'],
    });
  });

  it('shows nothing of a quiet one', () => {
    expect(heard(true)).toEqual({ returned: '+ @acme/pkg@1.0.0', out: [], err: [] });
  });
});

describe('the first release', () => {
  it('goes below the introduction even when no older version is there', () => {
    const empty = '# Changelog\n\nEvery version of Cast, newest first.\n';
    const first = empty.replace(
      '# Changelog\n',
      '# Changelog\n\n## 0.1.0\n\n### Minor Changes\n\n- abc1234: The bar.\n',
    );
    const tidied = tidyChangelog(first, '2026-12-04');
    expect(tidied.moved).toEqual(['0.1.0']);
    expect(tidied.text).toBe(
      '# Changelog\n\nEvery version of Cast, newest first.\n\n## 0.1.0\n\n_Released 2026-12-04._\n\n### Minor Changes\n\n- The bar.\n',
    );
  });
});

describe('the branches that release', () => {
  it('releases from main and a release line only, never from the Version Packages branch', () => {
    expect(releasable('main')).toBe(true);
    expect(releasable('release/1.x')).toBe(true);
    expect(releasable('changeset-release/main')).toBe(false);
    expect(releasable('phase/4-variants')).toBe(false);
  });
});

describe('the told diff a release attaches', () => {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-release-told-')));
  afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args],
      {
        cwd,
        encoding: 'utf8',
      },
    );
  const notes = (words: string) =>
    [
      "import { identity, protocol, role } from '@kurvball/cast';",
      `export const notes = role({ id: 'notes', version: 1, told: [identity('You write release notes.'), protocol(${JSON.stringify(words)})] });`,
      '',
    ].join('\n');

  it('names the tag before this one, never this one', () => {
    const before = previousTag('v999.0.0');
    expect(before === null || /^v\d+\.\d+\.\d+/.test(before)).toBe(true);
    if (before !== null) expect(previousTag(before)).not.toBe(before);
  });

  it('renders both commits’ roles through this checkout’s own Cast, and gives up without failing the release', () => {
    const project = join(scratch, 'notes-app');
    mkdirSync(join(project, 'roles'), { recursive: true });
    writeFileSync(join(project, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
    writeFileSync(join(project, 'roles', 'notes.ts'), notes('Group them.'));
    git(project, 'init', '-q');
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'v1');
    writeFileSync(join(project, 'roles', 'notes.ts'), notes('Group them by kind.'));
    expect(toldDiffSince('HEAD', project)).toBe(
      [
        '# What agents are told, since `HEAD`',
        '',
        '1 role changed.',
        '',
        '| Role | Version | What changed |',
        '| --- | --- | --- |',
        '| `notes` | 1, not raised | its fixed text |',
        '',
        '## `notes`, its fixed text',
        '',
        '```diff',
        '  …',
        '  ',
        '- Group them.',
        '+ Group them by kind.',
        '```',
        '',
      ].join('\n'),
    );
    expect(toldDiffSince('no-such-tag', project)).toBeNull();
  });
});
