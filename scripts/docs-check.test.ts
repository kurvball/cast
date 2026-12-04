import { describe, expect, it } from 'vitest';
import { checkPage } from './docs-check.ts';

const page = (body: string) =>
  `---\ntitle: A page\ndescription: What it holds.\ntype: guides\n---\n\n${body}\n`;

describe('the docs check', () => {
  it('finds a component behind a backtick, which a page shows as text', () => {
    expect(checkPage('a.mdx', page('`<Code code={sample} lang="ts" title="a.ts" />'))).toEqual([
      expect.objectContaining({ line: 7, says: expect.stringContaining('component behind a backtick') }),
    ]);
    expect(checkPage('a.mdx', page('<Code code={sample} lang="ts" title="a.ts" />'))).toEqual([]);
  });
});
