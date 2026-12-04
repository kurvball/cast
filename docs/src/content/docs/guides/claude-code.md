---
title: Render for Claude Code
description: The first message and the arguments a product starts the claude command with, from one role.
type: guides
sidebar:
  order: 3
---

`render(role, input, 'claude-code', options)` returns what a product needs to start an interactive `claude` session,
and starts nothing.

## The first message

`firstMessage` holds every section in order, joined by the role's `join`, then its `end`. A product passes it as the
last argument, after `--`. Claude Code reads it as the session's first user message.

## The arguments

`args` runs from the first flag to the first message. The program that runs `claude` (a path, a wrapper,
`/usr/bin/env -u …`) is the product's, so it is not in `args`.

| Order | Argument                                      | From                                                                                   |
| ----- | --------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1     | `--setting-sources <sources>`                 | `native['claude-code'].settingSources`                                                 |
| 2     | `--settings <file>`                           | `launch.settings`                                                                      |
| 3     | `--model <model>`, then `--effort <effort>`   | the render options, or `defaults`; none without a model                                |
| 4     | `--mcp-config <files…>`                       | `launch.toolServerConfig`, then `launch.mcpConfig`                                     |
| 5     | `--allowedTools mcp__<server> …`              | `toolServer`, only when `launch.toolServerConfig` is given; then `native…allowedTools` |
| 6     | `--disallowedTools a,b,c`                     | `native['claude-code'].disallowedTools`                                                |
| 7     | `--add-dir <dir>`, for each                   | `launch.addDirs`                                                                       |
| 8     | `--append-system-prompt` or `--system-prompt` | the `systemPrompt` option                                                              |
| 9     | `--permission-mode <mode>`                    | `native['claude-code'].permissionMode`                                                 |
| 10    | `--`, then the first message                  |                                                                                        |

The **launch values** change with every session (a settings file, an MCP config with a fresh token), so they come
from the product at render time:

```ts title="src/start-session.ts"
const rendering = render(developer, input, 'claude-code', {
  'claude-code': {
    launch: {
      settings: '/run/session-7/settings.json',
      toolServerConfig: '/run/session-7/workshop.mcp.json',
      mcpConfig: ['/run/session-7/servers.mcp.json'],
      addDirs: ['/srv/shared-docs'],
    },
  },
});
spawn('claude', rendering.args, { cwd });
```

## The system prompt

By default everything is in the first message. With `systemPrompt: 'append'`, the fixed and per-project sections go to
`--append-system-prompt` and the first message keeps the per-run ones; `'replace'` uses `--system-prompt` instead. A
top-level group that mixes per-run and fixed sections can't be split, and is refused in those modes.

Moving text into the system prompt changes what a session sees, so it is a decision of its own, made after a role
renders byte for byte what a product sends today.

## The hash

The rendering's `hash` covers what the agent is told: the first message, the system prompt, the model, the effort and
the tool settings. It leaves out the launch values, so two sessions of one role with one input have one hash.

## Tools

A role's tools are described once, on the role. A product's MCP server serves the same definitions:

```ts title="src/tool-server.ts"
import { toolsOf } from '@kurvball/cast';

for (const { name, description, inputSchema } of toolsOf(developer))
  server.tool(name, description, inputSchema);
```

`rolecast check` then sees when the text tells the agent about a tool the role doesn't give it.
