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

const SAMPLE = fileURLToPath(new URL('../docs/samples/guides/skill/', import.meta.url));
const SOURCE = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const KEPT = join(SAMPLE, 'SKILL.md');
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-docs-skill-')));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

describe('the skill sample in the skill guide, run as written', () => {
  it('renders the SKILL.md the guide shows, and imports it back to the same bytes', async () => {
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
    writeFileSync(join(project, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
    const said = await command(['render', 'release-notes', '--target', 'skill'], { cwd: project });
    expect(said).toMatchObject({ code: 0, err: '' });
    if (process.env.CAST_WRITE_GOLDEN === '1') writeFileSync(KEPT, said.out);
    expect(existsSync(KEPT), 'run with CAST_WRITE_GOLDEN=1, then review it').toBe(true);
    expect(said.out).toBe(readFileSync(KEPT, 'utf8'));
    mkdirSync(join(project, 'skill', 'release-notes'), { recursive: true });
    writeFileSync(join(project, 'skill', 'release-notes', 'SKILL.md'), said.out);
    const imported = await command(
      ['import', 'notes-again', 'skill/release-notes/SKILL.md', '--out', 'roles/notes-again.ts', '--json'],
      { cwd: project },
    );
    expect(JSON.parse(imported.out)).toMatchObject({ ok: true, skill: true });
    const back = await command(['render', 'notes-again', '--target', 'skill'], { cwd: project });
    expect(back.out).toBe(said.out);
  });
});
