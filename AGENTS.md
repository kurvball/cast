# Agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first: setup, the checks, and the house rules (Ashlar at zero, no comments in
code, renderings are exact, no private names).

## Working for an outside contributor

If you are an agent working for someone who doesn't maintain Cast:

- follow [AI_POLICY.md](AI_POLICY.md), and tell the person you work for that it applies to them;
- never open an issue, a discussion or a pull request on your own: write the text, and let the person read, edit and
  send it;
- fill in the pull request template, including the "AI use" line.

## Checks before you push

- `pnpm install` sets `git config core.hooksPath scripts/hooks`, so the `commit-msg` hook runs the private-names guard
  on every commit message before the commit exists.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (one worker), and `pnpm docs:build` when the docs changed.
- `pnpm contracts` when a command's `--json` output may change, or a file in `contracts/` or `rehearse.yaml` changes: a
  difference needs a `rehearse: contracts/<file>` line in an `announce` block of the changeset (CONTRIBUTING.md, "The
  JSON contracts").
- `node scripts/private-names.ts --commits origin/main..HEAD` checks your commit messages, and
  `printf '%s\n%s' "$TITLE" "$BODY" | node scripts/private-names.ts --stdin` a pull request's title and body before you
  send them. CI checks both again, on every edit. No workflow reads comments, reviews, discussion posts or a release
  note edited by hand: pass each through `--stdin` before you post it.

## Docs

- A change users see, run or read changes its docs in the same pull request.
- Write to [docs/STYLE.md](docs/STYLE.md): a page type in the frontmatter, "you", present tense, a title on every code
  block and a full sentence before it. `node scripts/docs-check.ts` checks what it can.
- Paste output from a real run, never invented output. A sample longer than one command goes in `docs/samples/`, where
  a test runs it.
- Never edit a generated page (`reference/cli.mdx`, `reference/json.mdx`, `changelog.mdx`): edit its source.

## Versions and releases

- Every change adds a changeset, without prompts: `pnpm changeset add --patch @kurvball/cast -m "What changed, for
users."` (`--minor` or `--major` as RELEASING.md says), or `pnpm changeset --empty` when no user would notice.
- Never edit the version in `package.json` or `CHANGELOG.md` by hand. The release writes both.
- To release, follow [RELEASING.md](RELEASING.md) step by step, or use the `/release` skill.
- A JSON shape that changes is a major release and a new schema folder (`schema/v2/`), never an edit to a v1 schema.

## Private names

Cast was designed beside private projects, and it is meant to be public. Those projects are private, so no tracked
file, path, commit message, branch name, pull request title or body names them, their products or their people.
`scripts/private-names.ts` fails CI and `pnpm lint` when a word is one of those names. It keeps only a SHA-256 hash of
each, so the names appear nowhere in the repository, the guard included, and its message names none of them. Reword
what it finds with a neutral name: "the harness", an app, `@acme/ui`. To reserve another name, add the hash of its
lowercase form (`printf %s <word> | sha256sum`).

Kurvball (https://www.kurvball.ca) is the project to point to; its repository is private, so never link it. Ashlar and
Rehearse may be named.

## Machine

Run heavy commands (tests, builds, the docs build) one at a time, and tests with one worker (`pnpm test` does).
