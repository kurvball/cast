---
title: Cast at a gate
description: Run rolecast check in CI, so a role's text and its tools can't drift apart, and a changed role gets a new version.
type: guides
sidebar:
  order: 5
---

`rolecast check` checks every role without calling a model, over the text each of its examples renders. It exits 1 on
an error, and lists the warnings.

```yaml title=".github/workflows/ci.yml"
- run: pnpm exec rolecast check
```

## Errors

| Rule              | Fails when                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `undeclared-tool` | What a role's agent reads names a tool it isn't granted, from any section, its end or a tool's description: see below                                        |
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
| `unknown-tool`    | While `check.tools` is unset, the text calls a snake_case name no role declares      |
| `outside-text`    | A section carries outside text, and no rules section says outside text is data       |
| `order`           | A fixed or per-project section comes after a per-run one                             |
| `provider-schema` | A `providerSchema` whose properties, required fields or types differ from the schema |

## A tool the agent is told about and not granted

An agent told to call a tool it doesn't have tries, fails, and loses the turn. `check` reads everything the agent
reads: the text every example renders, every section of it, the role's `end`, and each tool's description. So it finds
the name wherever it comes from: a fixed sentence, a block that lists waiting messages and what to do about them, or
outside text in the input, such as a learning someone wrote. It is an error, and `rolecast check` exits 1.

`check` knows a name is a tool when a role of the project declares it, when it is qualified (`mcp__<server>__<tool>`,
whatever the server's name), or when `cast.config.ts` lists it in `check.tools`. List every tool your product runs
there. Until you do, a snake_case name the text tells the agent to call ("call suggest_rule") that no role declares is
an `unknown-tool` warning: check can't tell a tool from a function in code, so it asks. Once `check.tools` is set, that
list decides, and the warning stops. Claude Code's own tools, such as `Read` or `Bash`, are tools to check only when
`check.tools` lists them.

A tool name with `_` or `-` matches as a whole word. A one-word name such as `wave` matches in backticks (`` `wave` ``
or `` `wave()` ``) or as "the wave tool"; written plainly ("call wave") it reads as a word, so write one-word tool
names in backticks.

A role is granted the tools it declares on its own tool server, and what its Claude Code options allow
(`native['claude-code'].allowedTools`, a whole server with `mcp__<server>`). An entry of `disallowedTools` takes a tool
away, by its name, by `mcp__<server>__<tool>` or with its whole server; an entry with a pattern, such as
`Bash(rm:*)`, only narrows the tool, and leaves it granted.

Fix the role, never the check: grant the tool, or stop naming it. When a word is truly not a tool in that text, such
as a verdict the agent answers with that shares a tool's name, `check.ignoreToolNames` takes it with the reason. An
entry never hides a qualified name, which is always a tool. Every entry is printed on every run, with the roles where
it skipped a mention, and in `--json` as `ignored`, so a gate never hides one:

```text title="Terminal"
shipper v1  c3afa6f91cdf  new
talker v1  2d8859805a90  new
ignored ship_it in talker, because a verdict the talker gives, not a tool it calls: it skipped a mention in talker.
2 roles: 0 errors, 0 warnings, 1 ignored name.
```

## Answer a pull request's gate

`rolecast check --gate` prints one gate answer instead: the JSON a pull request report reads from every Kurvball tool,
in Marquee's shape. With `--since`, it also shows what each agent is told that changed since that commit.

1. Fetch the base, so git has it: `actions/checkout` with `fetch-depth: 0`.
2. Run `rolecast check --gate --since origin/<base>`.
3. Hand its output to the report. It exits 0 when `ok` is true, and 1 when it is false.

The following run is on a branch that adds "Removed" to the notes role's headings, and raises its version:

````console title="Terminal"
$ pnpm exec rolecast check --gate --since HEAD
{
  "v": 1,
  "ok": true,
  "summary": "1 role changed what its agent is told; no error, no warning",
  "details": "### What agents are told\n\n| Role | Version | What changed |\n| --- | --- | --- |\n| `notes` | 1 → 2 | 1 example |\n\n#### `notes`, example \"two changes\"\n\n```diff\n  …\n  \n- Group the changes under Added, Changed and Fixed.\n+ Group the changes under Added, Changed, Fixed and Removed.\n  \n  …\n```",
  "annotations": [
    {
      "file": "roles/notes.ts",
      "level": "notice",
      "title": "told-changed",
      "message": "What this role tells its agent changed, in 1 example: \"two changes\". Version 1 → 2.",
      "id": "told-changed:notes"
    }
  ],
  "tool": {
    "name": "cast",
    "version": "1.2.0"
  }
}
````

- `ok` is false when `check` finds an error. A change to what an agent is told doesn't fail the gate on its own.
- `summary` is the line a report shows in its list of gates.
- `details` is Markdown: the findings, the roles whose words changed with their versions, and a diff of what each
  example's agent is told.
- Each finding is an annotation on its role file, on the line that names the tool when there is one. Each role that
  changed is a `notice`. An annotation's `id` stays the same from run to run.

To compare, `--since` checks the commit out in `.rolecast/` beside your roles, so their imports resolve as yours do,
renders its roles, and removes the checkout. `--gate` writes nothing else, so it takes no `--lock` or `--json`.

## The lock

`rolecast check --lock` writes `cast.lock.json` when nothing fails. Commit it. From then on, a role whose hash changes
without a new version fails `check` with `unraised`: raise the version, then lock again.
