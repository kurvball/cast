import { describe, expect, it } from 'vitest';
import { identity, role, task, tool } from './role.ts';
import { validate } from './validate.ts';

const told = [identity('You answer.'), task.run((input: { q: string }) => input.q)];
const examples = [{ name: 'q', input: { q: 'Q' } }];
const json = role({
  id: 'json-answer',
  version: 1,
  told,
  examples,
  contract: {
    schema: { type: 'object', properties: { title: { type: 'string', minLength: 1 } }, required: ['title'] },
  },
});
const finish = tool({
  name: 'finish',
  description: 'Ends the work.',
  inputSchema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] },
});
const ending = role({
  id: 'tool-answer',
  version: 1,
  told,
  examples,
  tools: [finish],
  contract: { endsWith: 'finish' },
});

describe('validate', () => {
  it('passes an answer that meets the schema, as text or as a value', () => {
    expect(validate(json, '{"title":"A"}')).toMatchObject({ v: 1, ok: true, failures: [] });
    expect(validate(json, { title: 'A' }).ok).toBe(true);
  });

  it('names no_answer, not_json and schema, with the pointer that failed', () => {
    expect(validate(json, '  ').failures.map((failure) => failure.code)).toEqual(['no_answer']);
    expect(validate(json, 'Sure! {"title"').failures.map((failure) => failure.code)).toEqual(['not_json']);
    const failed = validate(json, { title: '' });
    expect(failed.failures).toEqual([expect.objectContaining({ code: 'schema', pointer: '/title' })]);
  });

  it('checks a final tool call: the tool, then its input against the tool’s schema', () => {
    expect(validate(ending, { tool: 'finish', input: { summary: 'Done.' } }).ok).toBe(true);
    expect(validate(ending, { tool: 'wave', input: {} }).failures[0]!.code).toBe('wrong_tool');
    expect(validate(ending, { summary: 'Done.' }).failures[0]!.code).toBe('wrong_tool');
    expect(validate(ending, { tool: 'finish', input: {} }).failures[0]).toMatchObject({ code: 'schema' });
  });

  it('says when the contract ends with a tool the role never declared', () => {
    const lost = role({ id: 'lost', version: 1, told, examples, contract: { endsWith: 'finish' } });
    expect(validate(lost, { tool: 'finish', input: {} }).failures[0]!.code).toBe('unknown_tool');
  });

  it('takes any answer for a role with no contract', () => {
    const free = role({ id: 'free', version: 1, told, examples });
    expect(validate(free, 'plain text').ok).toBe(true);
  });
});
