---
title: Prove a move byte for byte
description: Move an existing prompt builder onto Cast, and prove before switching that nothing an agent is told has changed.
sidebar:
  order: 8
type: guides
---

A product that already builds what its agents are told (a function that returns a brief, a request builder) can move
onto Cast without changing one byte its agents see. The move is only safe when a proof says so, for every input that
matters.

## Capture what the product sends today

Run the product's own builder, from its own code, for a set of fixture inputs, and keep each output exactly: the
message, the arguments, or the request body. Don't type an expected string by hand: every byte must come from the
builder.

When the product's code needs a running app to load, load the builder's own module and fake only what writes nothing
an agent reads: a clock, a store, a network client that records instead of sending.

## Write the role from the builder's words

- Its fixed sentences become fixed sections, in the builder's order.
- Its per-run lines become `.run(fn)` sections, and per-project text `.project(fn)`.
- A line the builder adds only sometimes is a function that returns `null` when it doesn't.
- Lines joined by one newline inside a block joined by blank lines are a `group('\n', …)` inside a role whose `join` is
  `'\n\n'`.
- Its tools come from the definitions the product already serves, through `tool(...)`.
- What only one engine takes goes in `native`.

The role may reuse the product's string constants and the formatters of its own data, such as a document renderer.
It must not call the builder it replaces, or any helper that writes instructions: then the proof would compare the
builder with itself.

## Take every branch both ways

A builder has conditionals: a line added when a list is empty, a sentence for one kind of item, a fallback when a
document is missing. List them, and give each one a fixture on each side. A role's hash only sees the branches its
examples take, so the role's examples should take them all too.

- Some ways can't happen in production: a field the caller never passes, a value a reader always refuses. Write down
  why, and give them no fixture.
- A turn the product types into a session that is already running isn't a first message. Cast 1.0 renders first
  messages, so list those ways apart.
- Words that depend on the platform a build targets, such as "this Mac", are captured again as that build. If the role
  reads them from a constant the build sets, its hash differs per platform too, and a lock written on one fails
  `check` on the other: pass them in the role's input instead, so every build hashes the same.
- Text that shows only for some inputs is per-run text, even when its words never change: write it as a per-run
  function that returns it or `null`.
- When two kinds of start get different tools, they are two roles, and the product picks one per start.

## Compare

For each fixture, render the role with the same input and launch values, and compare with what was captured:

```ts title="test/move.test.ts"
const rendering = render(role, inputOf(fixture), 'claude-code', { 'claude-code': { launch } });
assert.equal(rendering.firstMessage, captured.message);
assert.deepEqual(rendering.args, captured.args);
```

For the Messages API, compare `JSON.stringify(rendering.body)` with the body the product hands its SDK, and
`rendering.request` with the request its provider builds, when the product adds its settings in a separate step.

## When check finds a defect in what the product sends today

The proof keeps today's bytes, so a role can carry a defect the builder has, such as a tool the agent is told about
and never granted. `rolecast check` fails on it, as it should. Don't silence it in the product's config:

1. Keep the faithful role, and list the defect in the proof itself, with why, so the proof fails on any other error.
2. Write the corrected role beside it, render it for the same fixtures, and require it to pass `check` with no error.
3. Switch the product to the corrected role, not the faithful one.

## Switch, then remove the builder

Switch the product to the rendering only when every fixture matches. Keep the fixtures as golden tests of the role,
remove the builder, and run `rolecast check` at the gate. From then on, a change to what an agent is told is a change
to a role: it shows in a rendering, changes a hash, and needs a new version.

## What Cast's own proofs did

Cast was proved this way against its two first consumers, from fresh clones, with nothing installed in them:

- Kurvball's idea pre-fill: the request and the body its own provider and dispatch build, for five ideas.
- A private harness's 13 briefs: the first message and the arguments of each, built by the harness's own code, with
  every conditional of each brief taken both ways, 167 fixtures in all, for both platforms the harness builds for.
  `check` found tools one brief tells its agent about and never grants it; the proof keeps that brief's faithful
  bytes beside a corrected one that passes.
