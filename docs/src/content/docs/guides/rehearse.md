---
title: Cast with Rehearse
description: Compare what agents are told on a change's base and head, through Cast's renderings, fake runs and run records.
sidebar:
  order: 7
type: guides
---

[Rehearse](https://github.com/kurvball/rehearse) compares a change's head with its base. Cast gives it three things to
compare, each through a command that prints JSON, and neither tool requires the other.

1. Find the roles a change affects. A role is a TypeScript module, so the files that import a shared fragment are in
   the import graph: `ashlar dependents` lists them, and Rehearse's `list --affected` reads that.
2. Render each affected role's examples on the base and on the head, with
   `rolecast render <role> --target <target> --example <name> --json`, and compare the renderings.
3. Play the same fake script on both sides, with `rolecast play <role> --script <file> --json`, and compare the run
   records.
4. Leave what a model does to a person: try the role on a recorded or a real model, and say whether it works.

## What the renderings show

A rendering carries the role's hash, a hash per section and the rendering's own `hash`, so the difference between the
base and the head says what changed and where. A rendering that changed while the role's version didn't is a change
nobody announced; `rolecast check` already fails it with `unraised` once the role is in the lock. No model runs, so
this comparison is exact.

## What the fake runs show

The run records say whether the agent still reaches the right tools, and whether its answer still meets the contract.
They hold hashes and names, never text, so they compare as exactly as the renderings.

## What a model does

A model's output isn't exact, so its comparison gives no verdict on its own. Cast's run record is a shape both sides
can write for it.
