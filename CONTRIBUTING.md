# Contributing to Cast

Thank you for helping. This file says what is likely to be accepted, how to set up, the house rules, and how a change
gets merged. By taking part, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md) and the [AI policy](AI_POLICY.md).
For a security problem, don't open an issue: see [SECURITY.md](SECURITY.md).

## What is likely to be accepted

- A fix for a bug that has an issue, with a test that fails without it.
- A rendering that differs from what an engine takes, shown with the engine's own documentation.
- Docs that are wrong, unclear or missing.
- A new target, a new part or a new command only after its issue is labelled `accepted`. Cast stays small on purpose:
  it renders, hashes, checks, validates and fakes, and it runs nothing. Proposals that make it run agents, call models,
  run tools or hold budgets won't be taken.

## Before you write code

1. A question goes to [Discussions › Q&A](https://github.com/kurvball/cast/discussions), and an idea to Discussions ›
   Ideas. When the maintainer agrees with an idea, they open an issue labelled `accepted`.
2. A bug goes to the bug form, which labels it `needs-triage`.
3. To take an issue, say so on it. If nobody has replied within 7 days, it's yours.

A pull request links its bug or its accepted issue. Docs fixes and typos need no issue.

## How fast you'll hear back

- An issue or a pull request gets a first reply within 7 days.
- An issue labelled `needs-info` closes after 14 days without an answer; reopen it any time.
- A pull request closes after 30 days without a response to a review.
- A security report: see [SECURITY.md](SECURITY.md).

## Set up

You need Node 22.18 or later, Git, and pnpm (the version `packageManager` names in `package.json`).

```sh
git clone https://github.com/kurvball/cast.git
cd cast
pnpm install
```

| Command           | What it does                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm build`      | Builds `dist/`: JavaScript and type declarations.                                                                                |
| `pnpm test`       | Runs the tests with Vitest, one worker. No test calls a model; from 0.3.0 they run roles on Cast's fake engine.                  |
| `pnpm lint`       | Checks no file uses a reserved private name and no Ashlar baseline exists, then runs Prettier, oxlint and `ashlar check`.        |
| `pnpm typecheck`  | Runs `tsc --noEmit`.                                                                                                             |
| `pnpm smoke`      | Packs Cast, installs the tarball in a fresh project and runs `rolecast` there.                                                   |
| `pnpm docs:build` | Builds the docs site, and fails on any warning or on any internal link or anchor that leads nowhere.                             |
| `pnpm contracts`  | Runs every command's `--json` on the fixture in `contracts/`, on your branch and where it left `origin/main`, and compares them. |

All seven pass before a pull request is merged. CI runs them on Node 22 and 24, and the contracts once, on Node 24.
It also runs the typecheck, the tests, the build and the smoke test on Windows, with Node 24: write paths with
`node:path` and import modules by file URL (`pathToFileURL`), never by a path joined with `/`. `pnpm contracts` needs a
POSIX shell: on Windows, run it from Git Bash.

To run Cast from source, without a build: `node src/cli.ts help`. `pnpm install` also points Git at `scripts/hooks`,
whose `commit-msg` hook checks each commit message for reserved names before the commit exists.

### The JSON contracts

Other tools, agents and CI jobs read what `rolecast` prints with `--json`. Each file in `contracts/` is a
[Rehearse](https://github.com/kurvball/rehearse) scenario that runs one command on the fixture project in
`contracts/project/`, and `pnpm contracts` compares what it prints on your branch with what it prints where your branch
left `origin/main` (run `git fetch origin` first). A difference fails unless a changeset your branch adds announces it,
below its summary:

````md title=".changeset/check-counts-notices.md"
---
'@kurvball/cast': minor
---

`rolecast check --json` counts notices, in `notices`.

```announce
rehearse: contracts/check.rehearse.yaml
```
````

A field added is a minor release; a field removed, renamed or retyped is a major one and a new schema folder, as
[RELEASING.md](RELEASING.md) says. Cast's release notes drop the `announce` block.

Each scenario is marked `contract: true`, so editing it says nothing by itself: a changeset announces every change to
a contract, whether its output changes, any field of its scenario changes (`run`, `covers`, `describe`, a `setAside`
rule; a comment or a reformat doesn't count), the set-aside rules in `rehearse.yaml` change, or it is renamed or
removed (announce its old id). One change passes unseen: `rehearse.yaml`'s `scenarios` globs no longer reading a
contract's file, so read such a change by hand. Each scenario checks its command's exit code
and that it printed something, so a command that crashes fails its scenario; to change an exit code on purpose, change
the scenario's `run` and announce it.

On a branch for an older line, compare with that line's base instead:
`pnpm exec rehearse compare --base "$(git merge-base HEAD origin/release/1.x)" --announce-from changesets 'contracts/**'`.

## House rules

### Ashlar at zero

Cast checks its own code with [Ashlar](https://github.com/kurvball/ashlar), and every rule holds at zero: there is no
`ashlar.baseline.json`, and CI fails if one appears. A pull request that breaks a rule fixes the code, never the
baseline.

### No comments in code

Ashlar's `no-comment` rule fails on any comment in code, tests included. If a line needs explaining, give it a better
name, or write a test that shows what it does. The reason for a change goes in its commit message and its pull request.

### Renderings are exact

A rendering is compared byte for byte by the products that use it. A change to what any target renders, even a space
or the order of two keys, changes every hash a product has kept, so it is a breaking change unless it fixes a rendering
that was wrong. From 0.2.0, golden files in the tests hold every rendering; update them only on purpose, and say so in
the changeset.

### No private names

Cast was designed beside private projects, and it is meant to be public. No file, path, commit message, branch name,
pull request title or body names them. `scripts/private-names.ts` keeps only a SHA-256 hash of each name and fails CI
when one appears. [AGENTS.md](AGENTS.md) says how to check before you push.

### Docs in the same pull request

A change that users see, run or read changes the docs in the same pull request. [docs/STYLE.md](docs/STYLE.md) says
how the pages are written, and `pnpm lint` checks what a machine can. A major change also adds its entry to the next
major's upgrade guide, in `docs/src/content/docs/upgrade/`; CI fails without it.

### Commit messages

Say what changed, in plain words, as one sentence. No prefixes such as `feat:`, and no ticket numbers. If the title
can't say why, the body does.

### Versions and the changelog

Every pull request that changes what a user sees adds a changeset: `pnpm changeset`, or without prompts
`pnpm changeset add --patch @kurvball/cast -m "..."`. A change nobody would notice adds an empty one,
`pnpm changeset --empty`. CI fails a pull request that has neither, except one that touches only `docs/`. Never edit the
version in `package.json` or `CHANGELOG.md` by hand: the release does both. [RELEASING.md](RELEASING.md) says how a
release goes and what counts as breaking. Thank an outside contributor by handle in the changeset.

## Branches and pull requests

- One change per pull request, from its own branch off `main`, with the template filled in, CI green and a changeset.
- A pull request is merged with a merge commit: no squash and no rebase, so every commit keeps its message.
- "Allow edits by maintainers" stays on, so the maintainer can finish a branch.
