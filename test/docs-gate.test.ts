import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { command } from '../src/command.ts';

const SAMPLE = fileURLToPath(new URL('../docs/samples/guides/gate/', import.meta.url));
const SOURCE = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const KEPT = join(SAMPLE, 'out.json');
const KEPT_DIFF = join(SAMPLE, 'told-diff.md');
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-docs-gate-')));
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

describe('the gate sample in the check guide, run as written', () => {
  it('answers with the one role whose words changed, announced, as the guide shows', async () => {
    const project = join(scratch, 'notes-app');
    cpSync(join(SAMPLE, 'roles'), join(project, 'roles'), { recursive: true });
    mkdirSync(join(project, 'node_modules', '@kurvball', 'cast'), { recursive: true });
    writeFileSync(
      join(project, 'node_modules', '@kurvball', 'cast', 'package.json'),
      JSON.stringify({ name: '@kurvball/cast', type: 'module', exports: './index.js' }),
    );
    writeFileSync(
      join(project, 'node_modules', '@kurvball', 'cast', 'index.js'),
      `export * from ${JSON.stringify(pathToFileURL(SOURCE).href)};\n`,
    );
    writeFileSync(join(project, '.gitignore'), 'node_modules\n');
    writeFileSync(join(project, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
    mkdirSync(join(project, '.changeset'));
    writeFileSync(join(project, '.changeset', 'config.json'), '{}\n');
    git(project, 'init', '-q');
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'base');
    const file = join(project, 'roles', 'notes.ts');
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace('Added, Changed and Fixed.', 'Added, Changed, Fixed and Removed.')
        .replace('version: 1,', 'version: 2,'),
    );
    cpSync(join(SAMPLE, 'changeset.md'), join(project, '.changeset', 'notes-removed.md'));
    const said = await command(['check', '--gate', '--since', 'HEAD', '--announce-from', 'changesets'], {
      cwd: project,
    });
    expect(said.code).toBe(0);
    if (process.env.CAST_WRITE_GOLDEN === '1') writeFileSync(KEPT, said.out);
    expect(existsSync(KEPT), 'run with CAST_WRITE_GOLDEN=1, then review it').toBe(true);
    const kept = JSON.parse(readFileSync(KEPT, 'utf8')) as { tool: { version: string } };
    const now = JSON.parse(said.out) as { tool: { version: string } };
    expect({ ...now, tool: { ...now.tool, version: kept.tool.version } }).toEqual(kept);
    const told = await command(['diff', '--since', 'HEAD'], { cwd: project });
    expect(told).toMatchObject({ code: 0, err: '' });
    if (process.env.CAST_WRITE_GOLDEN === '1') writeFileSync(KEPT_DIFF, told.out);
    expect(told.out).toBe(readFileSync(KEPT_DIFF, 'utf8'));
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'notes removed');
    expect((await command(['diff', '--since', 'HEAD'], { cwd: project })).out).toBe(
      '# What agents are told, since `HEAD`\n\nNo role changed what its agent is told.\n',
    );
    expect(await command(['diff'], { cwd: project })).toMatchObject({
      code: 2,
      err: expect.stringContaining('`rolecast diff` takes `--since <ref>`'),
    });
    expect(await command(['diff', 'notes', '--since', 'HEAD'], { cwd: project })).toMatchObject({ code: 2 });
  });
});
