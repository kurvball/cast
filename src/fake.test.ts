import { describe, expect, it } from 'vitest';
import { play, readScript } from './fake.ts';
import { identity, role, task, tool } from './role.ts';
import { render } from './render.ts';

const plan = tool({
  name: 'plan_it',
  description: 'Plans.',
  inputSchema: { type: 'object', properties: { steps: { type: 'array', minItems: 1 } }, required: ['steps'] },
});
const done = tool({
  name: 'done_it',
  description: 'Ends.',
  inputSchema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] },
});
const told = [identity('You work.'), task.run((input: { job: string }) => input.job)];
const examples = [{ name: 'job', input: { job: 'Do it.' } }];
const worker = role({
  id: 'worker',
  version: 1,
  told,
  examples,
  tools: [plan, done],
  contract: { endsWith: 'done_it' },
  defaults: { model: 'm', effort: 'low' },
});
const answerer = role({
  id: 'answerer',
  version: 1,
  told,
  examples,
  contract: { schema: { type: 'object', required: ['title'] } },
});
const run = (steps: unknown[], extra: object = {}) =>
  play(worker, { job: 'Do it.' }, readScript({ v: 1, steps, ...extra }));

describe('the fake engine', () => {
  it('plays calls to the tool the contract ends with, and gives a record the same every time', () => {
    const steps = [
      { call: 'plan_it', input: { steps: ['one'] } },
      { call: 'done_it', input: { summary: 'Done.' } },
    ];
    const result = run(steps, {
      start: '2026-12-03T10:00:00.000Z',
      stepMs: 60000,
      usage: { inputTokens: 10, outputTokens: 2 },
    });
    expect(result.ok).toBe(true);
    expect(result.record).toMatchObject({
      engine: 'fake',
      model: 'm',
      effort: 'low',
      started: '2026-12-03T10:00:00.000Z',
      ended: '2026-12-03T10:02:00.000Z',
      usage: { inputTokens: 10, outputTokens: 2 },
      outcome: 'answered',
      failures: [],
      rendering: render(worker, { job: 'Do it.' }, 'fake').hash,
    });
    expect(result.record.toolCalls.map((call) => call.name)).toEqual(['plan_it', 'done_it']);
    expect(JSON.stringify(run(steps).record)).toBe(JSON.stringify(run(steps).record));
  });

  it('fails a call to a tool the role does not declare, and an input its schema refuses', () => {
    expect(run([{ call: 'deploy', input: {} }]).record).toMatchObject({
      outcome: 'failed',
      failures: ['unknown_tool'],
    });
    expect(run([{ call: 'plan_it', input: { steps: [] } }]).record).toMatchObject({
      outcome: 'failed',
      failures: ['schema'],
    });
  });

  it('fails a run that never meets the contract, or keeps going after it ends', () => {
    expect(run([{ call: 'plan_it', input: { steps: ['a'] } }]).record.failures).toEqual(['no_answer']);
    const after = run([
      { call: 'done_it', input: { summary: 'x' } },
      { call: 'plan_it', input: { steps: ['a'] } },
    ]);
    expect(after.record.failures).toEqual(['after_end']);
    expect(run([{ answer: { summary: 'x' } }]).record.failures).toEqual(['wrong_tool']);
  });

  it('plays a final answer against a schema contract, and a scripted failure', () => {
    const good = play(answerer, { job: 'J' }, readScript({ v: 1, steps: [{ answer: { title: 'T' } }] }));
    expect(good.ok).toBe(true);
    const bad = play(answerer, { job: 'J' }, readScript({ v: 1, steps: [{ answer: {} }] }));
    expect(bad.record.failures).toEqual(['schema']);
    const timedOut = play(
      answerer,
      { job: 'J' },
      readScript({ v: 1, steps: [{ fail: 'timeout', says: 'Too slow.' }] }),
    );
    expect(timedOut.record).toMatchObject({ outcome: 'failed', failures: ['timeout'] });
  });

  it('refuses a script that is not one, and a start that is not a date', () => {
    expect(() => readScript({ steps: [] })).toThrow(/A fake script is/);
    expect(() => readScript({ v: 1, steps: [{ call: 'x' }] })).toThrow(
      /give its name as "call" and its "input"/,
    );
    expect(() => readScript({ v: 1, steps: [{ answer: 1, fail: 'x' }] })).toThrow(/must be one of/);
    expect(() => run([], { start: 'soon' })).toThrow(/isn't a date and time/);
  });

  it('renders the fake target: the text by placing, the tools and the contract', () => {
    const rendering = render(worker, { job: 'Do it.' }, 'fake');
    expect(rendering).toMatchObject({
      target: 'fake',
      text: { stable: 'You work.', run: 'Do it.' },
      model: 'm',
      effort: 'low',
    });
    expect(rendering.tools.map((each) => each.name)).toEqual(['plan_it', 'done_it']);
  });
});
