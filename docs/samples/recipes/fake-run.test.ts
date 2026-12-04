import { describe, expect, it } from 'vitest';
import { play, readScript } from '@kurvball/cast';
import { notes } from '../tutorial/2/roles/notes.ts';

describe('the notes role on the fake engine', () => {
  it('saves the notes, and calls nothing else', () => {
    const script = readScript({
      v: 1,
      steps: [{ call: 'save_notes', input: { notes: '## Fixed\n\n- The board loads.' } }],
    });
    const { record } = play(notes, notes.examples[0]!.input, script);
    expect(record.outcome).toBe('answered');
    expect(record.toolCalls.map((call) => call.name)).toEqual(['save_notes']);
  });
});
