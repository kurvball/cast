---
'@kurvball/cast': minor
---

Claude Code, the fake engine and check: `render(role, input, 'claude-code')` gives the first message and the arguments for `claude` in a set order, with the launch values a product passes and an optional system prompt; `render(role, input, 'fake')` and `play(role, input, script)` play fake scripts and give a content-free run record; `checkRoles` and `rolecast check` find a role told about a tool it lacks, a contract tool it lacks, a function section with no example, an unstable rendering, a schema the Messages API refuses, and a hash that changed without a new version, and `--lock` writes `cast.lock.json`; `toolsOf(role)` hands a role's tools to a product's MCP server; `rolecast play`; the schemas `check`, `play`, `run` and `fake-script`.
