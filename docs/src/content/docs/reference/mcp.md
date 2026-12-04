---
title: MCP server
description: What rolecast mcp serves to agents, each tool with the command it mirrors, its schema and its hints, and how to start it.
type: reference
---

`rolecast mcp` starts an [MCP](https://modelcontextprotocol.io) server on stdio, in the folder it starts in. The client
starts it, talks to it over stdin and stdout, and stops it. It opens no port, and writes nothing but the protocol on
stdout.

Each call runs the command it mirrors, with `--json`, in a fresh process, so a role you just changed is read anew.

## Its tools

| Tool       | Command                                                       | Answers with           | Hints                                     |
| ---------- | ------------------------------------------------------------- | ---------------------- | ----------------------------------------- |
| `list`     | `rolecast list`                                               | `list.schema.json`     | `readOnlyHint`, `idempotentHint`          |
| `render`   | `rolecast render <role> --target <t> [--input \| --example]`  | `render.schema.json`   | `readOnlyHint`, `idempotentHint`          |
| `check`    | `rolecast check [--lock]`                                     | `check.schema.json`    | `idempotentHint`; `destructiveHint` false |
| `validate` | `rolecast validate <role> <answer-file>`                      | `validate.schema.json` | `readOnlyHint`, `idempotentHint`          |
| `play`     | `rolecast play <role> --script <file> [--input \| --example]` | `play.schema.json`     | `readOnlyHint`, `idempotentHint`          |

A tool's arguments are its command's options in camelCase and its positional words: `render` takes `role`, `target`,
`input` and `example`; `validate` takes `role` and `answer`. `check` writes `cast.lock.json` with `lock`, so it isn't
read-only. `check --gate` isn't a tool: its answer is for a pull request report, not for an agent's loop.

## Answers and errors

- **An answer:** the command's `--json` object, in `structuredContent` and as one line of JSON in `content`. Each tool's
  `outputSchema` is its command's v1 schema, with its `$ref`s inlined.
- **A finding is not an error:** a check with an error, an answer that fails its contract and a fake run that fails
  answer with `ok: false` and `isError: false`.
- **A refusal is:** `isError: true`, with the command's error object in `content` and no `structuredContent`. Arguments
  the tool's schema doesn't allow are refused the same way, with the `usage` code.

Every call is quick, so the server sends no progress notifications.

## Start it

Claude Code starts a server from the repository's `.mcp.json`. The following runs the version the repository installs:

```json title=".mcp.json"
{
  "mcpServers": {
    "rolecast": { "command": "npx", "args": ["--no-install", "rolecast", "mcp"] }
  }
}
```

A project whose TypeScript Node can't strip gives the server its loader through `NODE_OPTIONS`, in the server's `env`,
as [Load roles Node can't strip](/guides/loaders/) says.
