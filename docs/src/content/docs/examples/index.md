---
title: Who uses it
description: The consumers Cast is being built against, and the example roles its repository will hold.
---

Cast is being built against two consumers, and each proof must match what that consumer sends today, byte for byte:

- [Kurvball](https://www.kurvball.ca), where a team agrees on what to build: from 0.2.0, Cast renders the Messages API
  request behind Kurvball's idea pre-fill, which drafts a title and a description for a new idea.
- A private harness that runs Claude Code agents: from 0.3.0, Cast renders the first message of each of its briefs, and
  the arguments it starts Claude Code with.

The repository's `examples/` folder will hold example roles in neutral words, one for each target, from 0.2.0.
