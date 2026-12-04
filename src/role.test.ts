import { describe, expect, it } from 'vitest';
import { CastError } from './errors.ts';
import { group, identity, knowledge, protocol, role, rules, task, tool, writeTold } from './role.ts';

interface Input {
  topic: string;
  note?: string;
}

const base = () => ({
  id: 'note-taker',
  version: 1,
  told: [
    identity('You write short notes.'),
    protocol('Write one line.'),
    task.run((input: Input) => `Topic: ${input.topic}`),
  ],
  examples: [{ name: 'tea', input: { topic: 'tea' } as Input }],
});

describe('a role', () => {
  it('refuses an id that is not a slug, a version below 1, and an empty told', () => {
    expect(() => role({ ...base(), id: 'Note Taker' })).toThrow(/lowercase words joined by hyphens/);
    expect(() => role({ ...base(), version: 0 })).toThrow(/version must be a whole number/);
    expect(() => role({ ...base(), told: [] })).toThrow(/tells the agent nothing/);
  });

  it('refuses a fixed section given a function, and a changing one given text', () => {
    expect(() => identity((() => 'x') as never)).toThrow(/use identity.project\(fn\) or identity.run\(fn\)/);
    expect(() => task.run('text' as never)).toThrow(/takes a function/);
  });

  it('refuses a tool declared twice, a tool name no engine takes, two sections or examples with one name', () => {
    const declared = tool({ name: 'save_note', description: 'Saves it.', inputSchema: { type: 'object' } });
    expect(() => role({ ...base(), tools: [declared, declared] })).toThrow(/declared twice/);
    expect(() => role({ ...base(), tools: [{ ...declared, name: 'save note' }] })).toThrow(
      /isn't one an engine takes/,
    );
    expect(() => role({ ...base(), told: [rules('a', { name: 'x' }), rules('b', { name: 'x' })] })).toThrow(
      /two sections are named "x"/,
    );
    expect(() => role({ ...base(), examples: [base().examples[0]!, base().examples[0]!] })).toThrow(
      /two examples/,
    );
  });

  it('refuses what is not a section, a section name that looks like Cast’s, and a malformed contract or defaults', () => {
    expect(() => role({ ...base(), told: [null as never] })).toThrow(/told\[0\] isn't a section or a group/);
    expect(() => role({ ...base(), told: [rules('a', { name: 'rules.2' })] })).toThrow(
      /looks like a name Cast gives/,
    );
    expect(() => role({ ...base(), contract: { endsWith: 'x', schema: {} } as never })).toThrow(
      /contract is one of/,
    );
    expect(() => role({ ...base(), defaults: { maxTokens: 0 } })).toThrow(/maxTokens must be a whole number/);
    expect(() => role({ ...base(), defaults: { thinking: 'enabled' as never } })).toThrow(
      /thinking is "adaptive"/,
    );
    expect(() => role({ ...base(), defaults: { modle: 'x' } as never })).toThrow(/have no `modle`/);
    expect(() => role({ ...base(), join: 1 as never })).toThrow(/`join` must be text/);
    expect(() =>
      role({ ...base(), examples: [{ name: 'when', input: { topic: 't', at: new Date(0) } as never }] }),
    ).toThrow(/isn't JSON/);
  });

  it('refuses a key a role does not have, a tool key it does not know, and native options that are not JSON', () => {
    expect(() => role({ ...base(), cache: true } as never)).toThrow(/a role has no `cache`/);
    const declared = tool({ name: 'save_note', description: 'Saves it.', inputSchema: { type: 'object' } });
    expect(() => role({ ...base(), tools: [{ ...declared, strict: 'yes' as never }] })).toThrow(
      /strict true or false/,
    );
    expect(() => role({ ...base(), tools: [{ ...declared, extra: 1 } as never] })).toThrow(/has no `extra`/);
    expect(() => role({ ...base(), native: { messages: { when: new Date(0) as never } } })).toThrow(
      /native options hold something that isn't JSON/,
    );
  });

  it('names each use of a section by its place, even when one section is used twice', () => {
    const shared = rules('Be brief.');
    const twice = role({ ...base(), told: [shared, task.run((input: Input) => input.topic), shared] });
    expect(writeTold(twice, { topic: 't' }).sections.map((section) => section.name)).toEqual([
      'rules.1',
      'task.1',
      'rules.2',
    ]);
  });

  it('freezes what it was given, so nothing changes after its hash', () => {
    const defaults = { model: 'claude-haiku-5-5' };
    const made = role({ ...base(), defaults });
    defaults.model = 'changed';
    expect(made.defaults.model).toBe('claude-haiku-5-5');
    expect(Object.isFrozen(made.defaults)).toBe(true);
  });

  it('says which section failed when its function throws or returns something other than text', () => {
    const throwing = {
      ...base(),
      told: [
        task.run((): string => {
          throw new Error('no topic');
        }),
      ],
    };
    expect(() => role(throwing)).toThrow(CastError);
    expect(() => role(throwing)).toThrow(/the section "task.1" failed to write its text: no topic/);
    expect(() => role({ ...base(), told: [task.run(() => 42 as never)] })).toThrow(
      /returned number, not text or null/,
    );
  });

  it('writes sections in order, leaves out a null one with its separator, and joins groups with their own text', () => {
    const made = role({
      ...base(),
      told: [
        identity('A'),
        group('\n', [protocol('B'), task.run((input: Input) => input.note ?? null), protocol('C')]),
        knowledge.project((input: Input) => `About ${input.topic}`),
      ],
    });
    const plain = writeTold(made, { topic: 'tea' });
    expect(plain.items.map((item) => item.text)).toEqual(['A', 'B\nC', 'About tea']);
    expect(plain.sections.map((section) => section.name)).toEqual([
      'identity.1',
      'protocol.1',
      'protocol.2',
      'knowledge.1',
    ]);
    expect(writeTold(made, { topic: 'tea', note: 'n' }).items[1]!.text).toBe('B\nn\nC');
  });
});

describe("a role's hash", () => {
  it('is the same for the same role, and stays the same however often it is made', () => {
    expect(role(base()).hash).toBe(role(base()).hash);
    expect(role(base()).hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when a word inside a function changes, as its example shows', () => {
    const changed = {
      ...base(),
      told: [...base().told.slice(0, 2), task.run((input: Input) => `Subject: ${input.topic}`)],
    };
    expect(role(changed).hash).not.toBe(role(base()).hash);
  });

  it('changes with the version, a fixed word, a tool, the contract, the defaults, or the order of a schema’s keys', () => {
    const hash = role(base()).hash;
    const declared = tool({ name: 'save_note', description: 'Saves it.', inputSchema: { type: 'object' } });
    expect(role({ ...base(), tools: [declared] }).hash).not.toBe(hash);
    const schema = (first: boolean) =>
      first ? { type: 'object', required: ['a'] } : { required: ['a'], type: 'object' };
    expect(role({ ...base(), contract: { schema: schema(true) } }).hash).not.toBe(
      role({ ...base(), contract: { schema: schema(false) } }).hash,
    );
    expect(role({ ...base(), version: 2 }).hash).not.toBe(hash);
    expect(role({ ...base(), told: [identity('You write notes.'), ...base().told.slice(1)] }).hash).not.toBe(
      hash,
    );
    expect(role({ ...base(), contract: { schema: { type: 'object' } } }).hash).not.toBe(hash);
    expect(role({ ...base(), defaults: { model: 'claude-haiku-5-5' } }).hash).not.toBe(hash);
  });

  it('does not see a wording change in a branch no example takes, which is why the proofs take every branch', () => {
    const branchy = (word: string) => ({
      ...base(),
      told: [task.run((input: Input) => (input.note === undefined ? input.topic : `${word}: ${input.note}`))],
    });
    expect(role(branchy('Note')).hash).toBe(role(branchy('Remark')).hash);
    const covered = (word: string) => ({
      ...branchy(word),
      examples: [...base().examples, { name: 'noted', input: { topic: 'tea', note: 'hot' } }],
    });
    expect(role(covered('Note')).hash).not.toBe(role(covered('Remark')).hash);
  });
});
