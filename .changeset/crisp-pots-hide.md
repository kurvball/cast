---
'@kurvball/cast': minor
---

`rolecast mcp` serves the project to agents over MCP on stdio, the pattern every Kurvball tool follows: the tools `list`, `render`, `check`, `validate` and `play` mirror their commands and answer with the same JSON as `--json`, with each command's schema as the tool's output schema. A finding answers with `ok: false`, and only a refusal is an error. The agent skill teaches each step both ways, and the docs serve it at `/SKILL.md`.
