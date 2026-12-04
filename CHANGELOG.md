# Changelog

Every version of Cast, newest first. Each section lists what users of the library and of `rolecast` will notice;
[RELEASING.md](RELEASING.md) says how a version is made.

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
