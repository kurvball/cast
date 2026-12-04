import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { CastError } from './errors.ts';
import { isObject } from './json.ts';
import type { Role } from './role.ts';

export interface LockEntry {
  readonly version: number;
  readonly hash: string;
}

export type Lock = Readonly<Record<string, LockEntry>>;

export type LockState = 'locked' | 'new' | 'raised' | 'unraised';

export function readLock(file: string): Lock {
  if (!existsSync(file)) return {};
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new CastError('lock', `${file} isn't JSON. Write it again with rolecast check --lock.`);
  }
  if (!isObject(value) || value.v !== 1 || !isObject(value.roles)) {
    throw new CastError(
      'lock',
      `${file} isn't a Cast lock (v 1). Write it again with rolecast check --lock.`,
    );
  }
  return value.roles as unknown as Lock;
}

export function lockStateOf(lock: Lock, role: Role<unknown>): LockState {
  const entry = lock[role.id];
  if (!entry) return 'new';
  if (entry.hash === role.hash) return entry.version === role.version ? 'locked' : 'raised';
  return entry.version === role.version ? 'unraised' : 'raised';
}

export function lockText(roles: readonly Role<unknown>[]): string {
  const sorted = [...roles].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const entries = Object.fromEntries(
    sorted.map((role) => [role.id, { version: role.version, hash: role.hash }]),
  );
  return `${JSON.stringify({ v: 1, roles: entries }, null, 2)}\n`;
}

export function writeLock(file: string, roles: readonly Role<unknown>[]): void {
  writeFileSync(file, lockText(roles));
}
