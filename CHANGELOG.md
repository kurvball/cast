# Changelog

Every version of Cast, newest first. Each section lists what users of the library and of `rolecast` will notice;
[RELEASING.md](RELEASING.md) says how a version is made.

## 1.7.0

_Released 2026-12-04._

### Minor Changes

- The `skill` target renders a role as an agent skill's SKILL.md: a frontmatter with its name and description (from `native.skill`), a blank line, then what the role tells its agent. `rolecast import` reads an existing SKILL.md as a skill, so the role it writes renders the file back byte for byte, and its JSON says so in `skill`.

## 1.6.0

_Released 2026-12-04._

### Minor Changes

- `rolecast import <id> <capture-file>...` writes a first role from the exact text agents were told, one file per run: the paragraphs every capture shares become fixed sections, the rest per-run sections, and each capture an example the role tells byte for byte, which it checks before it exits.

## 1.5.0

_Released 2026-12-04._

### Minor Changes

- rolecast check --gate --since <ref> --announce-from changesets fails each role added, changed or removed that no changeset the change adds announces with a `cast: <role>` line in an `announce` block, as Rehearse's changeset format says. A line Cast can't read is an error on its changeset line. Cast's own changelog and release notes drop the announce blocks.

## 1.4.0

_Released 2026-12-04._

### Minor Changes

- `rolecast mcp` serves the project to agents over MCP on stdio, the pattern every Kurvball tool follows: the tools `list`, `render`, `check`, `validate` and `play` mirror their commands and answer with the same JSON as `--json`, with each command's schema as the tool's output schema. A finding answers with `ok: false`, and only a refusal is an error. The agent skill teaches each step both ways, and the docs serve it at `/SKILL.md`. Calls run side by side, at most four at once and one that writes the lock at a time; a call past two minutes is stopped with the code `timeout`, `notifications/cancelled` stops one, and a crash answers with `internal`. Every `rolecast` command now sends what a role module prints as it loads to stderr, so its output, and its `--json` object, stay whole.

## 1.3.0

_Released 2026-12-04._

### Minor Changes

- `rolecast check --gate` prints the gate answer a pull request report reads, the shape every Kurvball tool's `--gate` prints: `ok`, a one-line summary, Markdown details, and an annotation on each role file for each finding. With `--since <ref>`, it checks out where the branch left that commit, inside the project, renders its roles, and shows each role whose words changed, its version, and a diff of what each example's agent is told.

## 1.2.0

_Released 2026-12-04._

### Minor Changes

- A new target, `agent-sdk`: `render(role, input, 'agent-sdk')` and `rolecast render --target agent-sdk` give the prompt and the options Claude's Agent SDK `query()` takes (system prompt, model, effort, setting sources, settings, MCP servers, allowed and disallowed tools, added folders, permission mode), named as the SDK names them, from the same `native['claude-code']` options and with the same words as the Claude Code target. The host adds its own process options. A new guide, Render for the Agent SDK, maps each CLI flag and lists what stays the host's.

## 1.1.0

_Released 2026-12-04._

### Minor Changes

- `toldLink(rendering)` gives what a run record keeps of what its agent was told: `{ role: { id, version, hash }, rendering, target }`, from a rendering of any target, so a run and the words it started from sit side by side.

## 1.0.0

_Released 2026-12-04._

### Major Changes

- Cast 1.0, the first stable release: every rendering, hash, export, command, exit code, JSON shape and config key is now held to the versioning table, and a breaking change is a major release with its upgrade page. It renders every role as 0.4 does. It ships the agent skill (`skill/cast/SKILL.md`), and the docs gain the guides to writing a role, Ashlar, Rehearse and loading roles Node can't strip, three recipes, the checks concept and the upgrade page.

## 0.4.0

_Released 2026-12-04._

### Minor Changes

- Breaking: the docs move to https://cast.kurvball.ca, and each JSON Schema's `$id` moves with them to https://cast.kurvball.ca/schema/v1/<name>.schema.json, where the docs site serves it. A tool that resolves a schema by its old `$id` resolves it by the new one.
- Breaking: `rolecast check` fails a role told about any tool it isn't granted, from whatever its agent reads: any section, a block about waiting messages or a learning in its input, the role's `end` and each tool's description. A qualified name counts on any server, and a one-word name in backticks or as "the … tool". A tool the role's Claude Code `allowedTools` allows counts as granted, and one its `disallowedTools` takes away doesn't. While `check.tools` is unset, a snake_case name the text calls that no role declares is a new warning, `unknown-tool`. A finding in the role's end says `end: true`, and one in a tool's description names that tool in `description`; the check schema's `rule` takes any lowercase rule name. `check.ignoreToolNames` is now a list of `{ name, role?, reason }`: every entry needs a reason, a role it names must exist, and each is printed on every run and in `--json` as `ignored`, with the roles where it skipped a mention, and none hides a qualified `mcp__` name. An ignored name no longer hides the `unnamed-tool` warning. Upgrade: turn each name into `{ name, role, reason }`.

### Patch Changes

- A new guide, "Prove a move byte for byte": capture what a product sends today, write the role from its builder, take every branch both ways, and keep a defect check finds out of the product's config.

## 0.3.0

_Released 2026-12-04._

### Minor Changes

- Claude Code, the fake engine and check: `render(role, input, 'claude-code')` gives the first message and the arguments for `claude` in a set order, with the launch values a product passes and an optional system prompt; `render(role, input, 'fake')` and `play(role, input, script)` play fake scripts and give a content-free run record; `checkRoles` and `rolecast check` find a role told about a tool it lacks, a contract tool it lacks, a function section with no example, an unstable rendering, a schema the Messages API refuses, and a hash that changed without a new version, and `--lock` writes `cast.lock.json`; `toolsOf(role)` hands a role's tools to a product's MCP server; `rolecast play`; the schemas `check`, `play`, `run` and `fake-script`.

## 0.2.0

_Released 2026-12-04._

### Minor Changes

- Roles and the Messages API: `role()` with sections, parts, stabilities, groups, tools, contracts, defaults, native options and examples; a hash per role, per section and per rendering; `render(role, input, 'messages')`, which gives the request and the body in a documented key order; `validate`; the lock file's states; and `rolecast list`, `render --target messages` and `validate`, each with `--json` and a schema in `schema/v1/`.

## 0.1.0

_Released 2026-12-04._

### Minor Changes

- Cast's bar from its first version: the MIT licence, the AI policy, the contributing and security rules, Ashlar at zero with no baseline, the private-names guard on every file, title, body and commit, the release pipeline, the docs site, and the `rolecast` command's skeleton (`help` and `--version`).
