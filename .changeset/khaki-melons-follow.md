---
'@kurvball/cast': minor
---

A new target, `agent-sdk`: `render(role, input, 'agent-sdk')` and `rolecast render --target agent-sdk` give the prompt and the options Claude's Agent SDK `query()` takes (system prompt, model, effort, setting sources, settings, MCP servers, allowed and disallowed tools, added folders, permission mode), named as the SDK names them, from the same `native['claude-code']` options and with the same words as the Claude Code target. The host adds its own process options. A new guide, Render for the Agent SDK, maps each CLI flag and lists what stays the host's.
