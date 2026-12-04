import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from '@kurvball/cast';
import { notes } from '../tutorial/2/roles/notes.ts';

const KEPT = new URL('./golden/', import.meta.url);
const WRITE = process.env.CAST_WRITE_GOLDEN === '1';

describe('what the notes role tells its agent', () => {
  for (const example of notes.examples) {
    it(`renders "${example.name}" exactly as kept`, () => {
      const file = new URL(`notes.${example.name.replaceAll(' ', '-')}.message.txt`, KEPT);
      const message = render(notes, example.input, 'claude-code').firstMessage;
      if (WRITE || !existsSync(file)) writeFileSync(file, message);
      expect(message).toBe(readFileSync(file, 'utf8'));
    });
  }
});
