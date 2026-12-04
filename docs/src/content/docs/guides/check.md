---
title: Cast at a gate
description: Run rolecast check in CI, so a role's text and its tools can't drift apart, and a changed role gets a new version.
type: guides
---

`rolecast check` checks every role without calling a model, over the text each of its examples renders. It exits 1 on
an error, and lists the warnings.

```yaml title=".github/workflows/ci.yml"
- run: pnpm exec rolecast check
```

## Errors

| Rule              | Fails when                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `undeclared-tool` | A role's text names a tool it isn't granted: one another role declares, one `check.tools` lists, or any `mcp__server__tool`, from whatever section writes it |
| `contract-tool`   | A contract ends with a tool the role doesn't declare                                                                                                         |
| `no-example`      | A role has per-project or per-run sections and no example                                                                                                    |
| `unstable`        | Rendering an example twice gives different bytes                                                                                                             |
| `renders-nowhere` | An example renders for neither Claude Code nor the Messages API                                                                                              |
| `refused-keyword` | A role rendered for the Messages API sends a schema with a keyword the API refuses; give a `providerSchema`. For a role that never renders for it, a warning |
| `unraised`        | A role's hash changed and its version didn't                                                                                                                 |
| `lowered`         | A role's version is older than the lock's                                                                                                                    |

## Warnings

| Rule              | Says                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------ |
| `unnamed-tool`    | The contract ends with a tool the text never tells the agent about                   |
| `outside-text`    | A section carries outside text, and no rules section says outside text is data       |
| `order`           | A fixed or per-project section comes after a per-run one                             |
| `provider-schema` | A `providerSchema` whose properties, required fields or types differ from the schema |

## A tool the agent is told about and not granted

An agent told to call a tool it doesn't have tries, fails, and loses the turn. `check` reads the text every example
renders, every section of it, so it finds the name wherever it comes from: a fixed sentence, a block that lists waiting
messages and what to do about them, or outside text in the input, such as a learning someone wrote. It is an error,
and `rolecast check` exits 1.

`check` knows a name is a tool when a role declares it, when it is qualified (`mcp__shop__refund`), or when
`cast.config.ts` lists it in `check.tools`. List every tool your product runs there, so a name no role declares is
caught too. A tool name with `_` or `-` matches as a whole word. A one-word name such as `wave` matches only inside
backticks, so ordinary prose doesn't trip it.

Fix the role, never the check: grant the tool, or stop naming it. When a word is truly not a tool in that text, such
as a verdict the agent answers with that shares a tool's name, `check.ignoreToolNames` takes it with the reason. Every
entry is printed on every run, with the roles where it skipped a mention, and in `--json` as `ignored`, so a gate never
hides one:

```text title="Terminal"
shipper v1  c3afa6f91cdf  new
talker v1  2d8859805a90  new
ignored ship_it in talker, because a verdict the talker gives, not a tool it calls: it skipped a mention in talker.
2 roles: 0 errors, 0 warnings, 1 ignored name.
```

## The lock

`rolecast check --lock` writes `cast.lock.json` when nothing fails. Commit it. From then on, a role whose hash changes
without a new version fails `check` with `unraised`: raise the version, then lock again.
