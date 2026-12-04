# How Cast's docs are written

Cast follows the docs standard every Kurvball open-source project shares, modelled on Astro's docs. This file is its
short form; `node scripts/docs-check.ts` (part of `pnpm lint`) checks what a machine can.

## One job per page

Every page sets `type` in its frontmatter, with a `title` and a `description`, and does that one job:

| Type          | Its one job                                                     |
| ------------- | --------------------------------------------------------------- |
| `overview`    | Say what Cast is and who it's for, with one real example        |
| `get-started` | Route the reader in seconds: a welcome line, the install, cards |
| `tutorial`    | Teach by building one role, unit by unit, with a check per unit |
| `concepts`    | Explain one idea and why it exists                              |
| `guides`      | Solve one named task, in numbered steps                         |
| `recipes`     | Give one short working example for one need                     |
| `reference`   | List everything, flat, each entry with its "Added in"           |
| `examples`    | Show Cast on Kurvball or a made-up app                          |
| `upgrade`     | Move a reader from one major version to the next                |
| `changelog`   | Record what changed, generated from Changesets                  |

The sidebar keeps five groups, in this order: Start, Learn, Do, Look up, For agents.

## Voice

- Address the reader as "you". Never "we", "I" or "let's".
- Present tense, active voice, short sentences, short paragraphs. No exclamation marks.
- Show before you explain: an example or real output first.
- Give instructions in the imperative, with the reason when it isn't obvious. Never "you should".
- Call one thing by one name: a role, a section, a rendering, a target, a hash.

## Code

- Every code block has a title: the file name, or `Terminal` for commands.
- A full sentence comes before every block. Never "like so".
- Output is pasted from a real run. A sample longer than one command lives in `docs/samples/`, a test runs it
  (`test/docs-samples.test.ts`), and the page imports the file.
- Samples use Kurvball or a made-up app, never a private project, and never another project's own prompts.

## Generated pages

`reference/cli.mdx` (from `src/usage.ts`), `reference/json.mdx` (from `schema/v1/`) and `changelog.mdx` (from
`CHANGELOG.md`) are written by `docs/scripts/generate.ts`. Edit their sources, never the pages. `llms.txt` is generated
by `starlight-llms-txt` at the build.

## Versions

A new command, option, config key, export or JSON output says `Added in: unreleased` (`since: 'unreleased'`,
`"x-added-in": "unreleased"` or `<Since v="unreleased" />`). The release replaces it with the version it releases
(`scripts/since.ts`). A major changeset needs an entry in `docs/src/content/docs/upgrade/`; CI fails without one.
