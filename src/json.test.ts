import { describe, expect, it } from 'vitest';
import { canonical, hashOf } from './json.ts';

describe('canonical JSON', () => {
  it('sorts keys by UTF-16 code unit, at every level, with no whitespace', () => {
    expect(canonical({ b: 1, a: { d: [3, { z: 0, Z: 1 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"Z":1,"z":0}]},"b":1}',
    );
    expect(canonical({ max_tokens: 1, maxLength: 2, Title: 3, summary: 4, é: 5 })).toBe(
      '{"Title":3,"maxLength":2,"max_tokens":1,"summary":4,"é":5}',
    );
  });

  it('leaves out an undefined value in an object, as JSON.stringify does', () => {
    expect(canonical({ a: undefined, b: 'x' })).toBe('{"b":"x"}');
  });

  it('refuses what JSON cannot hold, saying where', () => {
    expect(() => canonical({ when: new Date(0) })).toThrow(/\/when is a Date, which isn't JSON/);
    expect(() => canonical([() => 1])).toThrow(/\/0 is a function/);
    expect(() => canonical({ n: Number.NaN })).toThrow(/\/n is NaN/);
    expect(() => canonical({ big: 1n })).toThrow(/\/big is a bigint/);
    expect(() => canonical([undefined])).toThrow(/\/0 is undefined/);
    expect(() => canonical(new Map())).toThrow(/a Map/);
  });

  it('hashes the canonical form, so key order never changes a hash', () => {
    expect(hashOf({ a: 1, b: 2 })).toBe(hashOf({ b: 2, a: 1 }));
  });
});
