import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { lockStateOf, lockText, readLock } from './lock.ts';
import { identity, role } from './role.ts';

const folder = mkdtempSync(join(tmpdir(), 'cast-lock-'));
afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
const made = (version: number, text: string) => role({ id: 'a-role', version, told: [identity(text)] });

describe('the lock', () => {
  it('records each role’s version and hash, sorted by id', () => {
    const file = join(folder, 'cast.lock.json');
    writeFileSync(file, lockText([role({ id: 'b-role', version: 1, told: [identity('B')] }), made(1, 'A')]));
    const lock = readLock(file);
    expect(Object.keys(lock)).toEqual(['a-role', 'b-role']);
    expect(lock['a-role']).toEqual({ version: 1, hash: made(1, 'A').hash });
  });

  it('tells a locked role from a new one, a raised one and one that changed without a new version', () => {
    const lock = { 'a-role': { version: 1, hash: made(1, 'A').hash } };
    expect(lockStateOf(lock, made(1, 'A'))).toBe('locked');
    expect(lockStateOf(lock, made(1, 'A changed'))).toBe('unraised');
    expect(lockStateOf(lock, made(2, 'A changed'))).toBe('raised');
    expect(lockStateOf({}, made(1, 'A'))).toBe('new');
    expect(lockStateOf({ 'a-role': { version: 5, hash: made(1, 'A').hash } }, made(1, 'A'))).toBe('lowered');
  });

  it('reads no lock as empty, and refuses a file that isn’t one', () => {
    expect(readLock(join(folder, 'none.json'))).toEqual({});
    const bad = join(folder, 'bad.json');
    writeFileSync(bad, '{"roles": {}}');
    expect(() => readLock(bad)).toThrow(/isn't a Cast lock/);
    writeFileSync(bad, '{"v": 1, "roles": {"a-role": {"version": "one"}}}');
    expect(() => readLock(bad)).toThrow(/holds "a-role" without a version and a hash/);
  });
});
