# Cast

Cast gives every agent one versioned definition of what it is told, and renders it exactly for whichever engine runs
it: the Claude Code CLI, the Messages API, or a fake engine for tests. It runs nothing itself: no agent loop, no model
call, no tool, no budget.

[Docs](https://kurvball.github.io/cast/) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Changelog](CHANGELOG.md) · [AI policy](AI_POLICY.md)

## Status

Cast is being built in phases toward 1.0.0, as [docs/plans/v1.md](docs/plans/v1.md) says. This version holds the
project's bar: its licence, its rules, its release pipeline, its docs site and the `rolecast` command's skeleton. The
library and the commands that render, list, check, validate and play roles arrive in 0.2.0 and 0.3.0.

## Install

Cast isn't on npm. Each version is a [GitHub Release](https://github.com/kurvball/cast/releases) with the package's
tarball attached:

```sh
pnpm add -D https://github.com/kurvball/cast/releases/download/v<version>/kurvball-cast-<version>.tgz
pnpm exec rolecast --version
```

Cast needs Node 22.18 or later.

## The name

The project is Cast and its package is `@kurvball/cast`: Cast is made by [Kurvball](https://www.kurvball.ca) and ships
under Kurvball's scope. The command is `rolecast`, because a command named `cast` is already on many machines (Foundry's
Ethereum tool, for one), and npm's `cast` package is someone else's. Never run a bare `npx cast`.

## Where to ask

Questions and ideas go to [Discussions](https://github.com/kurvball/cast/discussions), bugs to the issue form, and
security problems to [SECURITY.md](SECURITY.md).

## Licence

MIT, © 2026 Kurvball. See [LICENSE](LICENSE). The licence covers the code, not the names Kurvball, Cast, Ashlar or
Rehearse: a project built on Cast that uses its name says it isn't affiliated with Kurvball.
