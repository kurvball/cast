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
import { schemaValidator } from '../src/schema.ts';
import { correction, firstTurn, nextPhase } from '../docs/samples/guides/turns/src/planner-session.ts';

const SAMPLE = fileURLToPath(new URL('../docs/samples/guides/turns/', import.meta.url));
const SOURCE = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'cast-docs-turns-')));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

function kept(name: string, out: string): void {
  const file = join(SAMPLE, name);
  if (process.env.CAST_WRITE_GOLDEN === '1') writeFileSync(file, out);
  expect(existsSync(file), 'run with CAST_WRITE_GOLDEN=1, then review it').toBe(true);
  expect(out).toBe(readFileSync(file, 'utf8'));
}

describe('the later-turns guide, run as written', () => {
  it('renders each turn as the guide shows, and checks the role with no finding', async () => {
    const project = join(scratch, 'planner-app');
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
    const run = (...args: string[]) => command(args, { cwd: project });
    const corrected = await run('render', 'planner', '--turn', 'corrected', '--target', 'claude-code');
    expect(corrected).toMatchObject({ code: 0, err: '' });
    kept('corrected.txt', corrected.out);
    const asJson = await run('render', 'planner', '--turn', 'corrected', '--target', 'messages', '--json');
    kept('corrected-messages.json', asJson.out);
    const valid = schemaValidator('render');
    expect(valid(JSON.parse(asJson.out)), JSON.stringify(valid.errors)).toBe(true);
    const fresh = await run('render', 'planner', '--turn', 'next-phase', '--target', 'claude-code');
    kept('next-phase.txt', fresh.out);
    const checked = await run('check');
    expect(checked.code).toBe(0);
    kept('check.txt', checked.out);
    const missing = await run('render', 'planner', '--turn', 'later', '--target', 'claude-code');
    expect(missing).toMatchObject({
      code: 2,
      err: expect.stringContaining('Its turns: corrected, next-phase.'),
    });
  });

  it('gives the host the prompt, the options and the told link for each turn', () => {
    const first = firstTurn('Add a dark mode to the settings page.');
    const later = correction({ words: 'Keep it to the settings page for now.' }, 'session-1');
    expect(later.prompt).toBe(readFileSync(join(SAMPLE, 'corrected.txt'), 'utf8'));
    expect(later.options).toEqual({ resume: 'session-1' });
    expect(later.told).toMatchObject({ role: first.told.role, target: 'agent-sdk', turn: 'corrected' });
    const phase = nextPhase({ phase: 2, notes: ['The toggle works.', 'Colors come from the theme tokens.'] });
    expect(phase.prompt).toMatch(/^Phase 2 starts fresh\./);
    expect(phase.options.systemPrompt).toEqual(first.options.systemPrompt);
    expect(phase.told.turn).toBe('next-phase');
  });
});
