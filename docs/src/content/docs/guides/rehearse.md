---
title: Cast with Rehearse
description: How Rehearse can compare what agents are told on a change's base and head, through Cast's renderings, fake runs and run records.
sidebar:
  order: 7
type: guides
---

Rehearse compares a change's head with its base. For agents, it can read three things Cast gives, each by a command
that prints JSON, with neither tool requiring the other.

## What agents are told

Rehearse renders each affected role on the base and on the head, `rolecast render <role> --target <t> --example <name>
--json`, and compares the renderings. The role's hash, the section hashes and the payload hash say what changed and
where. A rendering that changed while the role's version didn't is a change nobody announced; `rolecast check` already
fails it with `unraised` when the lock is kept.

This tier is free and exact: no model runs.

## What the plumbing does

Rehearse plays the same fake script on both sides, `rolecast play <role> --script <file> --json`, and compares the run
records: did the agent still reach the right tools, and does its answer still meet the contract? Also exact.

## What a model does

A model's output isn't exact, so this tier gives no verdict on its own: a person tries the role, on a recorded or a
real model, and says whether it works. Rehearse owns that design; Cast's run record is the shape both sides can write.

## Finding the affected roles

A role is a TypeScript module, so the files that import a shared fragment are already in the import graph: Ashlar's
`ashlar dependents` lists them, and Rehearse's `list --affected` reads that.
