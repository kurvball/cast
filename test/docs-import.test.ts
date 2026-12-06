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

const SAMPLE = fileURLToPath(new URL('../docs/samples/guides/import/', import.meta.url));
const SOURCE = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const KEPT_ROLE = join(SAMPLE, 'release-notes.ts');
const KEPT_OUT = join(SAMPLE, 'out.txt');
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-docs-import-')));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

describe('the import sample in the import guide, run as written', () => {
  it('writes the role the guide shows, which tells each capture byte for byte', async () => {
    const project = join(scratch, 'notes-app');
    cpSync(join(SAMPLE, 'captures'), join(project, 'captures'), { recursive: true });
    mkdirSync(join(project, 'node_modules', '@kurvball', 'cast'), { recursive: true });
    writeFileSync(
      join(project, 'node_modules', '@kurvball', 'cast', 'package.json'),
      JSON.stringify({ name: '@kurvball/cast', type: 'module', exports: './index.js' }),
    );
    writeFileSync(
      join(project, 'node_modules', '@kurvball', 'cast', 'index.js'),
      `export * from ${JSON.stringify(pathToFileURL(SOURCE).href)};\n`,
    );
    writeFileSync(join(project, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
    const said = await command(
      [
        'import',
        'release-notes',
        'captures/first-release.txt',
        'captures/one-fix.txt',
        'captures/two-features.txt',
      ],
      { cwd: project },
    );
    expect(said).toMatchObject({ code: 0, err: '' });
    const written = readFileSync(join(project, 'roles', 'release-notes.ts'), 'utf8');
    if (process.env.CAST_WRITE_GOLDEN === '1') {
      writeFileSync(KEPT_ROLE, written);
      writeFileSync(KEPT_OUT, said.out);
    }
    expect(existsSync(KEPT_ROLE), 'run with CAST_WRITE_GOLDEN=1, then review it').toBe(true);
    expect(written).toBe(readFileSync(KEPT_ROLE, 'utf8'));
    expect(said.out).toBe(readFileSync(KEPT_OUT, 'utf8'));
    const rendered = await command(
      ['render', 'release-notes', '--target', 'claude-code', '--example', 'two-features'],
      { cwd: project },
    );
    expect(rendered.out).toBe(readFileSync(join(SAMPLE, 'captures', 'two-features.txt'), 'utf8'));
  });
});
