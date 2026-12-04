---
'@kurvball/cast': minor
---

`rolecast mcp` serves the project to agents over MCP on stdio, the pattern every Kurvball tool follows: the tools `list`, `render`, `check`, `validate` and `play` mirror their commands and answer with the same JSON as `--json`, with each command's schema as the tool's output schema. A finding answers with `ok: false`, and only a refusal is an error. The agent skill teaches each step both ways, and the docs serve it at `/SKILL.md`. Calls run side by side, at most four at once and one that writes the lock at a time; a call past two minutes is stopped with the code `timeout`, `notifications/cancelled` stops one, and a crash answers with `internal`. Every `rolecast` command now sends what a role module prints as it loads to stderr, so its output, and its `--json` object, stay whole.
