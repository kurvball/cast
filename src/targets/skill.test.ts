import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkRoles } from '../check.ts';
import { render } from '../render.ts';
import { identity, protocol, role, rules, task } from '../role.ts';
import { schemaValidator } from '../schema.ts';
import { yamlScalar } from './skill.ts';

const notes = role({
  id: 'release-notes',
  version: 1,
  told: [identity('# Release notes'), protocol('Group the changes under Added, Changed and Fixed.')],
  end: '\n',
  native: { skill: { description: 'Use when asked to write release notes from a list of changes.' } },
});

describe('the skill target', () => {
  it('renders a SKILL.md: the frontmatter, a blank line, then what the role tells its agent', () => {
    const rendering = render(notes, undefined, 'skill');
    expect(rendering.skill).toBe(
      [
        '---',
        'name: release-notes',
        'description: Use when asked to write release notes from a list of changes.',
        '---',
        '',
        '# Release notes',
        '',
        'Group the changes under Added, Changed and Fixed.',
        '',
      ].join('\n'),
    );
    expect(rendering.hash).toBe(createHash('sha256').update(rendering.skill).digest('hex'));
    expect(rendering).toMatchObject({
      target: 'skill',
      name: 'release-notes',
      description: 'Use when asked to write release notes from a list of changes.',
    });
    expect(schemaValidator('render')(rendering)).toBe(true);
    expect(render(notes, undefined, 'skill')).toEqual(rendering);
    const named = role({
      id: 'notes-skill',
      version: 1,
      told: [identity('Hi.')],
      native: { skill: { name: 'notes', description: 'Use for notes.' } },
    });
    expect(render(named, undefined, 'skill').skill.split('\n')[1]).toBe('name: notes');
  });

  it('renders per-run sections from the input, as every target does', () => {
    const asked = role({
      id: 'asked',
      version: 1,
      told: [identity('# Asked'), task.run((input: { topic: string }) => `Write about ${input.topic}.`)],
      native: { skill: { description: 'Use when asked.' } },
      examples: [{ name: 'tea', input: { topic: 'tea' } }],
    });
    expect(render(asked, { topic: 'tea' }, 'skill').skill.endsWith('# Asked\n\nWrite about tea.')).toBe(true);
  });

  it('writes a description as plain YAML when it reads as text, and quoted when it would not', () => {
    for (const plain of [
      'Use in a repo with `ashlar.config.ts`, or when asked.',
      'a@b',
      'x - y',
      'Why? Because.',
    ])
      expect(yamlScalar(plain)).toBe(plain);
    for (const quoted of [
      'true',
      'No',
      '123',
      '0x1f',
      '.5',
      '+1',
      '1:30',
      '2001-01-01',
      '0b101',
      '=',
      '<<',
      '- a list',
      '@here',
      '`code`',
      '"quoted"',
      'key: value',
      'see #3',
      'ends:',
      ' padded',
      'tab\there',
      '',
    ])
      expect(yamlScalar(quoted)).toBe(JSON.stringify(quoted));
    expect(yamlScalar('a\u007fb\u0085c\u2028d\ufeffe\uffff')).toBe(
      '"a\\u007fb\\u0085c\\u2028d\\ufeffe\\uffff"',
    );
    expect(yamlScalar('lone \ud800')).toBe('"lone \\ud800"');
  });

  it('refuses a role whose skill options are wrong, and a skill rendering with none', () => {
    const made = (skill: unknown) => () =>
      role({ id: 'x', version: 1, told: [identity('X.')], native: { skill } as never });
    expect(made({ description: 'Use.', name: 'Bad Name' })).toThrow('its skill name is lowercase words');
    expect(made({ description: 'Use.', name: 'a'.repeat(65) })).toThrow('its skill name is lowercase words');
    expect(made({})).toThrow('its skill description is one line');
    expect(made({ description: 'two\nlines' })).toThrow('its skill description is one line');
    expect(made({ description: 'x'.repeat(1025) })).toThrow('its skill description is one line');
    expect(made({ description: 'Use.', tools: [] })).toThrow('its native skill options have no `tools`');
    expect(made('Use.')).toThrow('its native options are an object per target');
    const plain = role({ id: 'plain', version: 1, told: [identity('Plain.')] });
    expect(() => render(plain, undefined, 'skill')).toThrow('a skill rendering needs its description');
  });

  it('checks a skill role as any other', () => {
    const result = checkRoles(
      [
        { role: notes as never, file: 'roles/release-notes.ts' },
        {
          role: role({
            id: 'ruled',
            version: 1,
            told: [identity('# Ruled'), rules('Be brief.'), task.run((input: { x: string }) => input.x)],
            native: { skill: { description: 'Use when ruled.' } },
            examples: [{ name: 'one', input: { x: 'One.' } }],
          }) as never,
          file: 'roles/ruled.ts',
        },
      ],
      {},
    );
    expect(result.errors).toBe(0);
  });
});
