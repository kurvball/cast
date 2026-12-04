---
'@kurvball/cast': minor
---

Breaking: `rolecast check` fails a role told about any tool it isn't granted, from whatever its agent reads: any section, a block about waiting messages or a learning in its input, the role's `end` and each tool's description. A qualified name counts on any server, a one-word name when it is called or named as a tool, and, while `check.tools` is unset, a tool-shaped name the text calls. A tool allowed by the role's Claude Code `allowedTools` counts as granted. `check.ignoreToolNames` is now a list of `{ name, role?, reason }`: every entry needs a reason, a role it names must exist, and each is printed on every run and in `--json` as `ignored`, with the roles where it skipped a mention, and none hides a qualified `mcp__` name. An ignored name no longer hides the `unnamed-tool` warning. Upgrade: turn each name into `{ name, role, reason }`.
