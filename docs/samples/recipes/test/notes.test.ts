import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render } from '@kurvball/cast';
import { notes } from '../roles/notes.ts';

const KEPT = new URL('./golden/', import.meta.url);
const WRITE = process.env.CAST_WRITE_GOLDEN === '1';

describe('what the notes role tells its agent', () => {
  for (const example of notes.examples) {
    it(`renders "${example.name}" exactly as kept`, () => {
      const file = new URL(`notes.${example.name.replaceAll(' ', '-')}.message.txt`, KEPT);
      const message = render(notes, example.input, 'claude-code').firstMessage;
      if (WRITE) writeFileSync(file, message);
      expect(existsSync(file), `${file.pathname}: run with CAST_WRITE_GOLDEN=1, then review it`).toBe(true);
      expect(message).toBe(readFileSync(file, 'utf8'));
    });
  }
});
