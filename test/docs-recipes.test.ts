import { describe, expect, it } from 'vitest';
import { checkRoles } from '../src/check.ts';
import { render } from '../src/render.ts';
import type { Role } from '../src/role.ts';
import { developer } from '../docs/samples/guides/roles/developer.ts';
import { reviewer } from '../docs/samples/guides/roles/reviewer.ts';
import { startOptions } from '../docs/samples/guides/src/agent-start.ts';
import { schemaValidator } from '../src/schema.ts';
import { record, runSchema } from '../docs/samples/recipes/src/run-record.ts';

describe('the recipes, run as written', () => {
  it('writes a run record its schema accepts', () => {
    const validator = schemaValidator('run');
    expect(validator(record), JSON.stringify(validator.errors)).toBe(true);
    expect(runSchema.$id).toBe('https://cast.kurvball.ca/schema/v1/run.schema.json');
  });
});

describe("the guides' roles, run as written", () => {
  it('render for Claude Code and pass check with no finding', () => {
    for (const role of [reviewer, developer] as unknown as Role<unknown>[]) {
      for (const example of role.examples)
        expect(render(role, example.input, 'claude-code').firstMessage).not.toBe('');
      const checked = checkRoles([{ role, file: `${role.id}.ts` }], {});
      expect(checked.roles[0]!.findings, role.id).toEqual([]);
    }
  });
});

describe('the Agent SDK guide, run as written', () => {
  it('gives the prompt, the options with what the host adds, and the run record link', () => {
    const input = developer.examples[0]!.input;
    const workshop = { command: 'node', args: ['workshop.mjs'] };
    const start = startOptions(input, '/work', '/usr/bin/claude', workshop);
    const rendering = render(developer, input, 'agent-sdk', {
      'agent-sdk': {
        systemPrompt: 'append',
        fallbackModel: 'claude-sonnet-5-5',
        thinking: { type: 'adaptive', display: 'summarized' },
      },
    });
    expect(start.prompt).toBe(rendering.prompt);
    expect(start.options).toMatchObject({
      systemPrompt: rendering.options.systemPrompt,
      fallbackModel: 'claude-sonnet-5-5',
      thinking: { type: 'adaptive', display: 'summarized' },
      settings: { permissions: { deny: ['WebFetch'] } },
      mcpServers: { workshop },
      allowedTools: ['mcp__workshop'],
      cwd: '/work',
      pathToClaudeCodeExecutable: '/usr/bin/claude',
      additionalDirectories: ['/work'],
    });
    expect(start.told).toEqual({ role: rendering.role, rendering: rendering.hash, target: 'agent-sdk' });
  });
});
