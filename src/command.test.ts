import { describe, expect, it } from 'vitest';
import { command } from './command.ts';
import { VERSION } from './version.ts';

describe('rolecast', () => {
  it('prints its usage for help, and with no command', () => {
    expect(command(['help'])).toMatchObject({ code: 0, err: '' });
    expect(command([]).out).toContain('Usage: rolecast <command>');
  });

  it('prints the version package.json holds', () => {
    expect(command(['--version'])).toEqual({ code: 0, out: `${VERSION}\n`, err: '' });
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('refuses a command it does not know with exit code 2', () => {
    const said = command(['nope']);
    expect(said.code).toBe(2);
    expect(said.err).toContain('doesn\'t know the command "nope"');
  });
});
