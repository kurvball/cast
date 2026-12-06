import { describe, expect, it } from 'vitest';
import { changesOf, type Told } from './gate.ts';
import { toldDiff } from './told-diff.ts';

const told = (
  id: string,
  version: number,
  examples: [string, string][],
  turns?: [string, [string, string][]][],
): Told => ({
  id,
  version,
  hash: `${id}-${version}-${JSON.stringify([examples, turns])}`,
  file: `roles/${id}.ts`,
  examples: new Map(examples),
  ...(turns === undefined ? {} : { turns: new Map(turns.map(([turn, each]) => [turn, new Map(each)])) }),
});

describe('the told diff', () => {
  it('counts each kind, shows a new role and a gone one in full, and names a later turn’s example', () => {
    const base = [
      told(
        'notes',
        1,
        [['one', 'You write notes.\nGroup them.']],
        [['corrected', [['smaller', '> Smaller.']]]],
      ),
      told('old', 2, [['', 'You were here.\n']]),
    ];
    const head = [
      told('fresh', 1, [['first', 'You are new.']]),
      told(
        'notes',
        2,
        [['one', 'You write notes.\nGroup them.']],
        [['corrected', [['smaller', '> Much smaller.']]]],
      ),
    ];
    expect(toldDiff(changesOf(head, base), 'v1.2.0', { head, base })).toBe(
      [
        '# What agents are told, since `v1.2.0`',
        '',
        '1 role changed, 1 added, 1 removed.',
        '',
        '| Role | Version | What changed |',
        '| --- | --- | --- |',
        '| `fresh` | new, 1 | added |',
        '| `notes` | 1 → 2 | turn "corrected", example "smaller" |',
        '| `old` | 2, gone | removed |',
        '',
        '## `fresh`, example "first", new',
        '',
        '```diff',
        '+ You are new.',
        '```',
        '',
        '## `notes`, turn "corrected", example "smaller"',
        '',
        '```diff',
        '- > Smaller.',
        '+ > Much smaller.',
        '```',
        '',
        '## `old`, its fixed text, gone',
        '',
        '```diff',
        '- You were here.',
        '- ',
        '```',
        '',
      ].join('\n'),
    );
  });

  it('says when nothing changed, keeps a ref as code, and fences text that holds a fence', () => {
    expect(toldDiff([], 'main@{u}|x`', { head: [], base: [] })).toBe(
      '# What agents are told, since `main@{u}x`\n\nNo role changed what its agent is told.\n',
    );
    const base = [told('notes', 1, [['one', 'Say ```done```.']])];
    const head = [told('notes', 1, [['one', 'Say ````done````.']])];
    const out = toldDiff(changesOf(head, base), 'HEAD', { head, base });
    expect(out).toContain('| `notes` | 1, not raised | example "one" |');
    expect(out).toContain('`````diff\n- Say ```done```.\n+ Say ````done````.\n`````');
  });
});
