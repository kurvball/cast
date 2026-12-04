---
'@kurvball/cast': minor
---

`rolecast check` fails a role told about any tool it isn't granted, from whatever section names it, a block about waiting messages or a learning in its input included. `check.ignoreToolNames` is now a list of `{ name, role?, reason }`: every entry needs a reason, a role it names must exist, and each is printed on every run and in `--json` as `ignored`, with the roles where it skipped a mention. An ignored name no longer hides the `unnamed-tool` warning. Upgrade: turn each name into `{ name, role, reason }`.
