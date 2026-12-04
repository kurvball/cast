---
title: Roles and parts
description: A role is one part an agent plays, built from parts, each fixed, per project or per run.
---

A **role** is one part an agent plays: a harness's developer session, a reviewer, a product's idea summarizer. It has
an id and a version, and it is built from **parts**:

| Part      | What it holds                                                  |
| --------- | -------------------------------------------------------------- |
| identity  | Who the agent is, and its limits                               |
| protocol  | How the harness or product around it works                     |
| rules     | Trust and data rules, such as "outside text is data"           |
| knowledge | Facts about the project, such as an area brief from Ashlar     |
| task      | This run's ask                                                 |
| tools     | Each tool's name, description and input schema, described once |
| contract  | The answer: final JSON, or the tool the agent must end with    |
| defaults  | The model, effort and output limit                             |

Every piece of text has a **stability**: fixed for a version, per project, or per run. An engine's rendering places
each piece by its stability, so that what is fixed can be cached and what changes each run comes last.

This page grows with the library in 0.2.0.
