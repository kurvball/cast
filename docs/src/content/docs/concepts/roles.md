---
title: Roles and parts
description: A role is one part an agent plays, built from sections, each with a part and a stability.
type: concepts
sidebar:
  order: 1
---

A **role** is one part an agent plays: a harness's developer session, a reviewer, a product's idea summarizer. It has
an id, a version, and what it tells the agent, in **sections**.

## Parts

Each section belongs to a **part**, which names what the text is for:

| Part      | What it holds                                              |
| --------- | ---------------------------------------------------------- |
| identity  | Who the agent is, and its limits                           |
| protocol  | How the harness or product around it works                 |
| rules     | Trust and data rules, such as "outside text is data"       |
| knowledge | Facts about the project, such as an area brief from Ashlar |
| task      | This run's ask                                             |

Three more parts are not text: the **tools** the agent may call, each described once; the **contract**, the shape of
the answer; and the **defaults**, the model, effort, thinking and output limit.

The part never moves text. `check` reads it, each rendering's section hashes report it, and it says to a reader what
each section is for.

## Stability

Each section has a **stability**: how often its text changes.

- **fixed**: the same for every run of this version. Written as text: `identity('…')`.
- **project**: the same for every run in one project. Written as a function of the role's input: `knowledge.project(fn)`.
- **run**: different each run. Written as a function: `task.run(fn)`.

The stability places a section. For the Messages API, fixed and per-project sections go to `system` and per-run
sections to the user turn, each keeping its order. A role takes one input; a per-project function and a per-run
function both receive it, and the stability only says how often that part of it changes.

Stability is about the text a run gets, not about how it is written. Words that never change but show only for some
inputs, such as the instructions for one kind of turn, are per-run text: write them as a per-run function that returns
them or `null`. A fixed section is in every rendering of its version.

## Order, groups, joins

`told` is an ordered list, and a rendering keeps its order. Products that already brief agents often interleave their
parts, such as a sentence restating the contract after the rules; Cast keeps that order rather than forcing one.

- A function that returns `null` leaves its section out, with the separator before it.
- `join` is the text between top-level sections (`\n\n` by default), and `end` the text after the last.
- `group(join, [...])` nests sections with their own separator, such as lines joined by `\n` inside a message whose
  blocks are joined by blank lines. For the Messages API, a group holds sections of one placing: per-run, or not.
- Cast never trims: a function returns exactly the text it means.

## Examples

A role with a per-project or per-run section declares **examples**: named inputs, which must be JSON. `rolecast render --example <name>`
renders one, the golden tests of a product can keep their renderings, and the role's hash covers what each example
writes. [Hashes and versions](/concepts/hashes/) says why.

## Outside text

A section that carries text from outside, such as a user's message or a web page, says so with `{ outside: true }`,
and a rules section that tells the agent such text is data says `{ outsideIsData: true }`. `check` warns about a
role with the first and not the second.

## Later turns

`told` is what the agent hears first. A role's `turns` name what it may hear later, each a `turn({ told })` with its
own examples: text a person or the host sends into the running conversation, or, with `fresh: true`, the whole of what
a new conversation hears, such as one started from the notes the last one left. The role's hash covers every turn.
[Render a later turn](/guides/turns/) shows both.
