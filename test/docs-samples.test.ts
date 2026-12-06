import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { command } from '../src/command.ts';

const SAMPLES = fileURLToPath(new URL('../docs/samples/tutorial/', import.meta.url));
const OUT = join(SAMPLES, 'out');
const WRITE = process.env.CAST_WRITE_GOLDEN === '1';
const scratch = mkdtempSync(join(tmpdir(), 'cast-tutorial-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

function kept(name: string, text: string): void {
  const file = join(OUT, name);
  if (WRITE) writeFileSync(file, text);
  expect(
    existsSync(file),
    `${name} has no kept output. Write it on purpose: CAST_WRITE_GOLDEN=1 pnpm test.`,
  ).toBe(true);
  expect(
    text,
    `The tutorial's output ${name} changed. If on purpose, run CAST_WRITE_GOLDEN=1 pnpm test.`,
  ).toBe(readFileSync(file, 'utf8'));
}

async function run(cwd: string, ...args: string[]): Promise<{ code: number; text: string }> {
  const said = await command(args, { cwd });
  return { code: said.code, text: `${said.out}${said.err}` };
}

function stage(name: string, unit: string, role: string, lock?: string): string {
  const folder = join(scratch, name);
  cpSync(join(SAMPLES, unit), folder, { recursive: true });
  writeFileSync(join(folder, 'roles', 'notes.ts'), role);
  if (lock) cpSync(lock, join(folder, 'cast.lock.json'));
  return folder;
}

const roleOf = (unit: string) => readFileSync(join(SAMPLES, unit, 'roles', 'notes.ts'), 'utf8');

describe('the tutorial, run as written', () => {
  it('unit 1: lists, renders for the Messages API, and validates', async () => {
    const unit = join(SAMPLES, '1');
    const list = await run(unit, 'list');
    expect(list.code).toBe(0);
    kept('1-list.txt', list.text);
    kept('1-render.txt', (await run(unit, 'render', 'notes', '--target', 'messages')).text);
    const good = await run(unit, 'validate', 'notes', 'answers/good.json');
    expect(good.code).toBe(0);
    kept('1-validate-good.txt', good.text);
    const bad = await run(unit, 'validate', 'notes', 'answers/bad.json');
    expect(bad.code).toBe(1);
    kept('1-validate-bad.txt', bad.text);
  });

  it('unit 2: renders for Claude Code, with and without launch values', async () => {
    const unit = join(SAMPLES, '2');
    kept('2-render.txt', (await run(unit, 'render', 'notes', '--target', 'claude-code')).text);
    const launched = JSON.parse(
      (
        await run(
          unit,
          'render',
          'notes',
          '--target',
          'claude-code',
          '--input',
          'inputs/launch.json',
          '--json',
        )
      ).text,
    ) as {
      args: string[];
    };
    kept('2-args.json', `${JSON.stringify(launched.args.slice(0, -1), null, 2)}\n`);
  });

  it('unit 3: checks, locks, refuses an unraised change, locks the raise, and plays', async () => {
    const first = stage('3-first', '3', roleOf('2'));
    const checked = await run(first, 'check');
    expect(checked.code).toBe(0);
    kept('3-check.txt', checked.text);
    kept('3-lock.txt', (await run(first, 'check', '--lock')).text);
    kept('3-lock.json', readFileSync(join(first, 'cast.lock.json'), 'utf8'));
    const changed = stage(
      '3-changed',
      '3',
      roleOf('3').replace('  version: 2,', '  version: 1,'),
      join(first, 'cast.lock.json'),
    );
    const unraised = await run(changed, 'check');
    expect(unraised.code).toBe(1);
    kept('3-unraised.txt', unraised.text);
    const raised = stage('3-raised', '3', roleOf('3'), join(first, 'cast.lock.json'));
    const relocked = await run(raised, 'check', '--lock');
    expect(relocked.code).toBe(0);
    kept('3-relock.txt', relocked.text);
    const saves = await run(raised, 'play', 'notes', '--script', 'scripts/saves.json');
    expect(saves.code).toBe(0);
    kept('3-play-saves.txt', saves.text);
    const publishes = await run(raised, 'play', 'notes', '--script', 'scripts/publishes.json');
    expect(publishes.code).toBe(1);
    kept('3-play-publishes.txt', publishes.text);
    const record = JSON.parse(
      (await run(raised, 'play', 'notes', '--script', 'scripts/saves.json', '--json')).text,
    ) as { record: unknown };
    kept('3-record.json', `${JSON.stringify(record.record, null, 2)}\n`);
  });
});
