import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { render } from '../src/render.ts';
import { ideaSummary } from '../examples/roles/idea-summary.ts';

const GOLDEN = fileURLToPath(new URL('./golden/', import.meta.url));
const WRITE = process.env.CAST_WRITE_GOLDEN === '1';

function golden(name: string, text: string): void {
  const file = `${GOLDEN}${name}`;
  if (WRITE) writeFileSync(file, text);
  expect(
    existsSync(file),
    `${name} has no golden file. Write it on purpose: CAST_WRITE_GOLDEN=1 pnpm test.`,
  ).toBe(true);
  expect(
    text,
    `${name} changed. If on purpose, run CAST_WRITE_GOLDEN=1 pnpm test and say so in the changeset.`,
  ).toBe(readFileSync(file, 'utf8'));
}

describe('the example roles, byte for byte', () => {
  for (const example of ideaSummary.examples) {
    it(`idea-summary for the Messages API: ${example.name}`, () => {
      const rendering = render(ideaSummary, example.input, 'messages');
      const slug = example.name.replace(/\W+/g, '-');
      golden(`idea-summary.messages.${slug}.body.json`, JSON.stringify(rendering.body));
      golden(`idea-summary.messages.${slug}.request.json`, JSON.stringify(rendering.request));
      golden(`idea-summary.hash.txt`, `${ideaSummary.hash}\n`);
    });
  }
});
