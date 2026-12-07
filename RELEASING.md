# Releasing Cast

Cast releases with [Changesets](https://github.com/changesets/changesets). Each pull request carries a small file
saying what it changes and how much; a release gathers those files into a version and a changelog section. Nobody
edits the version in `package.json` or `CHANGELOG.md` by hand. This pipeline is Ashlar's, copied; the differences are
named where they are.

**Why changesets, and not a changelog edited in each pull request:** several agent sessions may work on Cast at once.
When each one adds its line under the same heading, every merge after the first conflicts. A changeset is a file of its
own in `.changeset/`, so parallel pull requests never touch the same lines.

## What a release is

- **A version** follows [semantic versioning](https://semver.org/spec/v2.0.0.html): `major.minor.patch`.
- **A tag** `vX.Y.Z` on the commit that holds that version.
- **A GitHub Release** for the tag, its notes the version's section of `CHANGELOG.md`, with the package's tarball
  (`kurvball-cast-X.Y.Z.tgz`, what `pnpm pack` makes) attached.
  When there is a previous tag, it also carries `told-diff.md`: what the agents of the roles in `examples/` are told
  that changed since that tag, as `rolecast diff` prints it.
- **The docs** at https://cast.kurvball.ca, on GitHub Pages, built from the release's tag, once Pages is on.
- **A version on npm**, `@kurvball/cast`, published with provenance through trusted publishing, once its switch is on;
  see [Switches](#switches).

The private docs package, `cast-docs`, is never versioned or tagged (`ignore` in `.changeset/config.json`).

## What counts as breaking

Products import Cast and compare what it renders byte for byte, and other tools read its JSON. So these are Cast's
public API:

- **The renderings**: every byte each target renders for a role and an input, the key order of the `messages` body
  included, and every hash Cast computes. A product that kept a hash must get the same hash from the next minor
  version.
- **The library's exports** from `@kurvball/cast`, and what each one means.
- **The command and its options**: `rolecast render`, `list`, `check`, `validate`, `play` and `help`, and every flag.
- **The exit codes**: 0 when all is well, 1 when a check or a validation fails, 2 when a command or the config is
  wrong.
- **The JSON outputs**, as `schema/v1/*.schema.json` describes them.
- **The config**: what `cast.config.ts` takes, and what it means.

| Change                                                                                                                                                                                   | Bump      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| A rendering or a hash that changes for the same role and input; an export, command, flag or output field removed or renamed; an exit code that means something else; a new `check` error | **major** |
| A new export, target, command, flag, config key or optional output field; a new `check` warning                                                                                          | **minor** |
| A fix that keeps every rendering, shape and meaning                                                                                                                                      | **patch** |

Before 1.0.0, Cast follows semver's rule for 0.x: a change this table calls major is released as a minor, and its
changeset starts with "Breaking:" and says what a user does about it. That includes a stricter `check`, a config key
whose shape changes, and a v1 schema's `$id`. From 1.0.0 on, the table holds as written.

A rendering that was wrong (it differed from what the engine takes, or from what the docs say) is fixed in a patch or a
minor, and the changeset says which renderings change, so a product knows which hashes to renew.

A JSON shape that changes is a major release **and a new schema folder**: `schema/v1/` stays as it is, and the new
shape goes in `schema/v2/`, with the output's `v` raised. Never edit a v1 schema to change a shape; adding an optional
field is the only edit a v1 schema takes.

## Every pull request

1. Make the change on its own branch.
2. Add a changeset. Without prompts, as an agent does:

   ```bash
   pnpm changeset add --minor @kurvball/cast -m "rolecast render takes --example, to render a role's own example input."
   ```

   `--patch` or `--major` instead, as [What counts as breaking](#what-counts-as-breaking) says. The message is what
   users read in the changelog: say what changed for them. It writes `.changeset/<random-name>.md`, which you commit
   with the change. A person can run `pnpm changeset` and answer its questions instead.

   A change no user would notice (tests, CI, the release machinery) still needs one, empty:

   ```bash
   pnpm changeset --empty
   ```

   A pull request that touches only `docs/` needs none: the docs package is never released.

   An empty changeset changes no version. While only empty ones are waiting, the Release workflow opens no Version
   Packages pull request and releases nothing (its log says "All changesets are empty. Not creating PR"); they stay in
   `.changeset/` until the next real release deletes them.

3. Open the pull request. CI runs `changeset status --since=origin/<base>` and fails when the pull request has no
   changeset. The "Private names" workflow checks the tracked files, the pull request's title, body and branch, and
   every commit message, again on every edit (`scripts/private-names.ts`; AGENTS.md says why).

A changeset written by hand quotes the scoped name:

```markdown
---
'@kurvball/cast': minor
---

`rolecast render` takes `--example`, to render a role's own example input.
```

## Release from `main`

1. **Merge pull requests into `main` as usual.** On every push to `main`, the Release workflow
   (`.github/workflows/release.yml`) looks at `.changeset/`. While changesets are waiting, it opens or updates one pull
   request, **Version Packages (main)**, from the branch `changeset-release/main`. That pull request runs
   `pnpm release:version`: `changeset version` raises `package.json`, writes the new section into `CHANGELOG.md` and
   deletes the changesets, then `scripts/changelog.ts` puts the section under the changelog's introduction and adds its
   release date beneath its `## X.Y.Z` heading.
2. **Read the Version Packages pull request.** Its diff is the release: the new version and its changelog section. Edit
   the changelog wording on that branch if it needs it. If GitHub calls it behind `main`, the workflow's run for the
   newest push is still going or failed: wait for it, or re-run it, rather than merging a release that lacks the newest
   changes.
3. **Wait for its checks.** GitHub doesn't run workflows by itself for a pull request that a workflow opens with
   `GITHUB_TOKEN`, so the Release workflow starts CI and the name check on its branch (`gh workflow run`). They show
   on the pull request's commit. A `pull_request` run held for approval (`action_required`, no jobs) is GitHub holding
   the bot's own event: ignore it. If no dispatched run shows, start them yourself:
   `gh workflow run ci.yml --ref changeset-release/main` and the same for `names.yml`.
4. **Merge it** with a merge commit. The push to `main` runs the Release workflow again. With no changesets left, it
   runs `pnpm release:publish` (`scripts/release.ts`), which:
   - stops with an error if the tag `vX.Y.Z` exists on another line (a release branch already shipped that version):
     add a changeset so this branch gets the next one;
   - packs the tarball;
   - tags the commit `vX.Y.Z` and pushes the tag, unless it is there;
   - creates the GitHub Release with the version's changelog section as its notes, and the tarball and `told-diff.md`
     attached, marked as the latest release, unless it exists. It writes `told-diff.md` with
     `rolecast diff --since <the previous tag>` in `examples/`, through `scripts/self-import.ts`, so the roles of both
     commits load this checkout's own Cast and compare their words; if that fails, the release goes without it and
     says why;
   - publishes the tarball to npm, with provenance, only when that switch is on, under the dist-tag `latest`, unless
     that version is there;
   - writes the tag to the file `CHANGESETS_OUTPUT` names, as a `git-tag` event, which is how the Changesets action
     learns that something was released (its `published` output);
   - then, from `main` and while `DOCS_PAGES` is `true`, the Release workflow's `docs` job calls `docs.yml` with the
     new tag, which builds the docs from it and deploys them to GitHub Pages.

Each step skips only itself when it is already done, so **a release that fails halfway is finished by re-running the
Release workflow** on the Version Packages merge commit (Actions › Release › Re-run jobs). If GitHub never started it (its events can
lag when Actions is degraded), start it yourself: `gh workflow run release.yml --ref main`.

To see what a release would do without doing it, from a checkout of the merged commit:

```bash
node scripts/release.ts --dry-run
```

## Hotfix

**If `main` holds nothing you need to hold back**, a hotfix is an ordinary patch release: fix it on a branch,
add a `patch` changeset, merge, then merge the Version Packages pull request. Done.

**If `main` holds unreleased work that mustn't ship yet** (a major change waiting, for instance), fix the
released line on its own branch:

1. Branch from the last tag of that line, named for its major version:

   ```bash
   git fetch --tags
   git switch -c release/1.x v1.0.0
   git push -u origin release/1.x
   ```

   If `release/1.x` already exists, use it: `git switch release/1.x && git pull`.

2. Fix it on a branch off `release/1.x`, with a `patch` changeset, and open the pull request **into
   `release/1.x`**. CI runs on it, and checks the changeset against `release/1.x`.
3. Merge it. The Release workflow runs on `release/1.x` as it does on `main`: it opens **Version Packages
   (release/1.x)** from `changeset-release/release/1.x` into `release/1.x`, and starts CI on it.
4. Merge that pull request. The workflow tags `v1.0.1` and creates its GitHub Release, **not** marked as the
   latest (`--latest=false`), so `main`'s newest release keeps that place. When npm is on, it publishes under
   the dist-tag `release-1.x`, never `latest` (npm refuses a dist-tag such as `v1` that reads as a version
   range).
5. Bring the fix forward to `main`: open a pull request from a branch off `main` that cherry-picks the fix's
   commit (not the version commit):

   ```bash
   git switch -c forward/fix-name main
   git cherry-pick <the fix's commit>
   ```

   Keep the changeset the cherry-pick brought with it; add one only if it brought none.

   Changesets makes one bump from every changeset waiting, so two patches still make one patch. If `main` has
   not released since the line was cut and everything waiting on it is a patch, its next Version Packages
   pull request shows the very version the hotfix took (`1.0.1`), and the release would stop with the "exists
   on another line" error. Before merging that pull request, raise one waiting changeset to `minor` (edit its
   front matter on `main`), so `main` ships `1.1.0`. If it was merged anyway, nothing was tagged: add a
   changeset and the next Version Packages pull request moves past the taken version.

   `main` then ships the fix in its next release, and `CHANGELOG.md` on `main` gains that release's section;
   the hotfix's own section stays on `release/1.x` and in its GitHub Release.

## Switches

Both are written into the Release workflow and off until their repository variable says otherwise.

### npm

Cast publishes to npm as `@kurvball/cast` through npm's [trusted publishing](https://docs.npmjs.com/trusted-publishers):
the Release workflow proves who it is to npm with a short-lived OpenID Connect token, so, once it is set up, no npm
token is stored anywhere, and every version carries a provenance statement that ties it to the commit and the workflow
run that built it. `scripts/release.ts` runs `npm publish <tarball> --tag <dist-tag> --access public --provenance`;
the release job has `id-token: write`, and its Node 24 ships npm 11.5.1 or later, which the script checks before it
publishes. Publishing stays off until the repository variable `NPM_PUBLISH` is `true`.

Provenance needs a public repository: a publish from a private one fails. To switch npm on, once the repository is
public, the package's owner on npmjs.com:

1. **Publishes the first version once with a token,** since npm sets up trusted publishing on a package's own settings,
   and `@kurvball/cast` has none until its first version: create a granular access token that may publish
   `@kurvball/cast` in the `@kurvball` scope, add it as the repository secret `NPM_TOKEN`, set the repository variable
   `NPM_PUBLISH` = `true`, and merge the waiting Version Packages pull request (or re-run the Release workflow on the
   latest Version Packages merge). The release publishes that version, with provenance.
2. **Links the package to this workflow.** On npmjs.com, the package `@kurvball/cast`, then **Settings › Trusted
   publishing**: add a GitHub Actions publisher with the organization `kurvball`, the repository `cast`, the workflow
   `release.yml`, and no environment. Under **Allowed actions**, allow direct publishing with `npm publish`: a
   publisher added since September 2026 allows only `npm stage publish` until you do, and the release runs
   `npm publish`. npm drops a new publisher that hasn't published within two days, so add it close to a release, or
   add it again before the next one.
3. **Deletes the secret `NPM_TOKEN` and revokes the token:** from then on, trusted publishing needs neither. In the
   package's **Settings › Publishing access**, "Require two-factor authentication and disallow tokens" then refuses
   any token, and trusted publishing still works.

The release log shows what npm says as it publishes, its notices included: the registry and dist-tag it publishes to,
and the link to the provenance statement in the transparency log.

Each later release publishes on its own. A release from `main` publishes under the dist-tag `latest`; one from a
`release/*` branch under `release-<major>.x`. A user installs it with `pnpm add -D @kurvball/cast`, pins a version
with `@kurvball/cast@1.9.0`, or a line with `@kurvball/cast@^1`, and checks where it came from with
`npm audit signatures`.

Without the secret `NPM_TOKEN`, the release log warns `Failed to replace env in config: ${NODE_AUTH_TOKEN}`:
`setup-node` writes an `.npmrc` that reads the token, and there is none. Trusted publishing doesn't use it.

### The docs on GitHub Pages

They go to https://cast.kurvball.ca, GitHub Pages under a custom domain. Pages needs a public repository, or GitHub
Pro for a private one, so they wait for the public step. To switch them on:

1. Turn Pages on with GitHub Actions as its source: `gh api -X POST repos/kurvball/cast/pages -f build_type=workflow`
   (or **Settings › Pages › Source: GitHub Actions**).
2. Add the DNS `CNAME` record `cast` → `kurvball.github.io`, set `cast.kurvball.ca` in **Settings › Pages › Custom
   domain**, and turn on **Enforce HTTPS**.
3. Add the repository variable `DOCS_PAGES` = `true`.
4. Deploy once without a release: `gh workflow run docs.yml`.

`.github/workflows/docs.yml` deploys them. It builds the docs from a tag, a branch or a commit (its `ref` input; empty
means the latest release), with the Pages address (`DOCS_SITE`) and path (`DOCS_BASE`, empty at a domain's root), and
deploys `docs/dist`. A release from `main` runs it with the new tag; a person can run it at any time from `main`
(`gh workflow run docs.yml -f ref=v1.0.0`). It builds in one job and deploys in another; if the deploy fails, re-run
the failed jobs only.

With its own domain, Pages serves the site at the root: `configure-pages` gives no path, and the deploy builds the
site just as CI does, with Starlight's link validator on. The site also serves each JSON Schema at its `$id`,
`https://cast.kurvball.ca/schema/v1/<name>.schema.json`. Without a domain, Pages serves the site under a path
(`kurvball.github.io/cast/`). Then `DOCS_BASE` is that path, and `docs/scripts/build.ts` moves every root link under it
once the site is built. Every docs build, with a path or without, then checks every internal link and asset of the
built site: each must lead to a file, and each `#anchor` to an id on its page, or the build fails. CI builds the docs
at the root, as Pages serves them.

## Repository settings the workflow needs

- **Settings › Actions › General › Workflow permissions: "Allow GitHub Actions to create and approve pull
  requests"**, so the Release workflow can open the Version Packages pull request. It is on for `kurvball/cast`.
- Nothing else: the workflow uses `GITHUB_TOKEN` only.

## Going public

Cast is built to go public in place. The day it does, in this order:

1. Check that `node scripts/private-names.ts`, `node scripts/private-names.ts --commits main` and a look at every
   pull request title and body pass; the CI history says they did.
2. Change the visibility (the owner's act).
3. Add a ruleset on `main`: a pull request, the checks **Node 22**, **Node 24** and **No private project names**, merge
   commits only, no force-push or deletion. (GitHub refuses rulesets on a private repository on the org's plan.)
4. Turn on private vulnerability reporting, Dependabot alerts and secret scanning.
5. Turn on Pages, its domain and `DOCS_PAGES`, as above.
6. npm: the first version, the trusted publisher and `NPM_PUBLISH`, as above.

## Without the workflow

If the workflow can't run, a person can do the same by hand from a clean checkout of the branch:

```bash
pnpm release:version
git commit -am "Version Packages (main)" && git push
pnpm release:publish
```

`release:publish` needs `gh` signed in, with the right to push tags and create releases. It never publishes to npm by
hand: provenance needs the workflow, so leave `NPM_PUBLISH` unset, then re-run the Release workflow on that commit to
publish the version.
