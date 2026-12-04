---
title: Adopt Cast
description: How a product moves its existing prompt builders onto Cast without changing a byte of what its agents are told.
type: guides
sidebar:
  order: 9
---

A product that already briefs agents can move to Cast one role at a time, and prove each move changed
nothing:

1. Write the role with the builder's own sentences, in the builder's order. `rolecast import` writes a first one from
   what the builder produced: [Import a role from what agents were told](/guides/import/).
2. For each fixture input, compare Cast's rendering with the builder's output, byte for byte.
3. Switch the product to the rendering only when every role matches, then remove the builders.
4. Run `rolecast check` at the product's gate, so the protocol and the tools can't drift apart again.

Cast's own proofs follow these steps: Kurvball's idea pre-fill matches byte for byte from 0.2.0, and a private harness's
briefs from 0.3.0. [Prove a move byte for byte](/guides/prove/) says how to capture, compare and take every branch both
ways.
