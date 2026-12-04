---
title: The examples in Cast's repository
description: Two example roles in Cast's repository, one for each engine, with the commands that render, validate, play and check them.
type: examples
sidebar:
  order: 2
---

Cast's repository holds two example roles for a made-up product, in `examples/`. Build Cast first, then run each command
from that folder.

## The idea summarizer

`roles/idea-summary.ts` turns a rough idea into a title and a summary, for the Messages API. The following commands
render it, render it with other options, and validate a bad answer, which exits with 1.

```sh title="Terminal"
node ../dist/cli.js render idea-summary --target messages --example 'feedback from a page'
node ../dist/cli.js render idea-summary --target messages --input inputs/sonnet.json --json
node ../dist/cli.js validate idea-summary answers/bad.json
```

## The developer

`roles/developer.ts` makes one change to a codebase in a Claude Code session, with three tools of its own and a
contract that ends with `hand_in`. The following commands render its first message and its arguments, play a script
that finishes and one that calls a tool it lacks, and check both roles.

```sh title="Terminal"
node ../dist/cli.js render developer --target claude-code
node ../dist/cli.js render developer --target claude-code --input inputs/launch.json --json
node ../dist/cli.js play developer --script scripts/finishes.json
node ../dist/cli.js play developer --script scripts/calls-an-unknown-tool.json
node ../dist/cli.js check
```
