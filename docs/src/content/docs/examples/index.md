---
title: Who uses it
description: The example roles in Cast's repository, and the consumers Cast is built against.
---

## The idea summarizer

`examples/roles/idea-summary.ts` turns a rough idea into a title and a summary, for the Messages API. From the
repository's `examples/` folder, after `pnpm build`:

```sh
node ../dist/cli.js list
node ../dist/cli.js render idea-summary --target messages --example 'feedback from a page'
node ../dist/cli.js render idea-summary --target messages --input inputs/sonnet.json --json
node ../dist/cli.js validate idea-summary answers/bad.json
```

The last exits 1 and says which field is missing.

## The consumers

- [Kurvball](https://www.kurvball.ca), where a team agrees on what to build. From 0.2.0, Cast renders the Messages API
  request behind Kurvball's idea pre-fill, byte for byte: the same request, the same body, and the same digest as
  Kurvball's own ledger, for every idea its proof tries.
- A private harness that runs Claude Code agents: from 0.3.0, Cast renders the first message of each of its briefs, and
  the arguments it starts Claude Code with.
