---
title: Checks and run records
description: The three ways Cast tests a role without a model, check, validate and play, and what a run record holds.
type: concepts
sidebar:
  order: 4
---

Cast never calls a model. It tests a role three ways without one, each answering a different question.

## check: is the role sound?

`rolecast check` reads every role of the project, over the text each of its examples renders. It looks for what would
go wrong at run time or drift unseen: a tool the agent is told about and isn't granted, a contract that ends with a
tool the role lacks, a rendering that changes between two renders, a schema the Messages API refuses, and a role whose
hash changed without a new version. Errors fail it, so it belongs at a gate; warnings are listed. The lock,
`cast.lock.json`, is what ties each role's hash to its version from one run to the next. At a pull request's gate,
`check --gate --since <ref> --announce-from changesets` also fails a change to what an agent is told that no changeset
announces.

## validate: does this answer meet the contract?

`rolecast validate` takes one answer, a final JSON answer or a final tool call, and checks it against the role's
contract: its schema, or the tool it ends with and that tool's input schema. It is how you check a real answer you
kept, or one you wrote by hand, without running the agent again.

## play: does a whole run end the way the role says?

`rolecast play` plays a fake script against the role: tool calls, a final answer, or a failure, step by step. The
fake engine refuses a tool the role doesn't declare, an input its schema refuses, and a run that never meets the
contract. It ends with a run record, the same one every time for the same script.

## The run record

A run record holds what a run did, and none of what was said:

- the role's id, version and hash, and the hash of the rendering the run started from;
- the engine, the model and the effort;
- when it started and ended, and the tokens it used;
- each tool call's name and the hash of its input;
- how it ended, answered, failed or cancelled, and why it failed.

It holds hashes and names, never text, so you can keep it, compare two of them, and send it to a tool that compares
runs, without keeping a transcript. A run record of your own, or one several tools share, keeps the same link to what
the agent was told: `toldLink(rendering)` gives the role's id, version and hash, the rendering's hash and the target.
The rendering's hash says whether two runs started from the same text; to read that text, render the role again with the
run's input, and the hashes match.

## What none of them do

None of them judges whether the agent did good work: that takes a model, or a person, and a comparison between runs.
Cast keeps what each run started from exact, so that comparison has something firm to stand on.
