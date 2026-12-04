import { render, sha256, type RunRecord } from '@kurvball/cast';
import runSchema from '@kurvball/cast/schema/v1/run.schema.json' with { type: 'json' };
import { notes } from '../tutorial/2/roles/notes.ts';

const input = { version: '2.4.1', changes: ['The board loads twice as fast'] };
const rendering = render(notes, input, 'claude-code');

export const record: RunRecord = {
  v: 1,
  role: rendering.role,
  rendering: rendering.hash,
  engine: 'claude-code',
  model: 'claude-haiku-5-5',
  effort: 'low',
  started: '2026-12-04T09:00:00.000Z',
  ended: '2026-12-04T09:00:41.000Z',
  usage: { inputTokens: 1820, outputTokens: 214 },
  toolCalls: [
    { name: 'save_notes', inputHash: sha256('{"notes":"## Changed\\n\\n- The board loads twice as fast."}') },
  ],
  outcome: 'answered',
  failures: [],
};

export { runSchema };
