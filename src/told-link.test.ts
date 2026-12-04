import { describe, expect, it } from 'vitest';
import { render } from './render.ts';
import { identity, role, task, tool } from './role.ts';
import { toldLink } from './told-link.ts';

const notes = role({
  id: 'release-notes',
  version: 2,
  told: [identity('You write release notes.'), task.run((input: { changes: string }) => input.changes)],
  tools: [tool({ name: 'save_notes', description: 'Saves them.', inputSchema: { type: 'object' } })],
  defaults: { model: 'claude-haiku-5-5', maxTokens: 400 },
  examples: [{ name: 'one change', input: { changes: 'Faster.' } }],
});

describe('the link a run record keeps to what its agent was told', () => {
  it('gives the role, the rendering and the target, for every target, and nothing else', () => {
    for (const target of ['claude-code', 'messages', 'fake'] as const) {
      const rendering = render(notes, { changes: 'Faster.' }, target);
      const link = toldLink(rendering);
      expect(link).toEqual({ role: rendering.role, rendering: rendering.hash, target });
      expect(JSON.stringify(Object.keys(link))).toBe('["role","rendering","target"]');
      expect(Object.keys(link.role)).toEqual(['id', 'version', 'hash']);
      expect(link.role.id).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
      expect(link.role.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(link.rendering).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('is plain JSON, apart from the rendering it came from', () => {
    const rendering = render(notes, { changes: 'Faster.' }, 'claude-code');
    const link = toldLink(rendering);
    expect(link.role).not.toBe(rendering.role);
    expect(JSON.parse(JSON.stringify(link))).toEqual(link);
  });
});
