---
title: Adopt Cast
description: How a product will move its existing prompt builders onto Cast without changing a byte of what its agents are told.
---

From 0.2.0, a product that already briefs agents can move to Cast one role at a time, and prove each move changed
nothing:

1. Write the role with the builder's own sentences, in the builder's order.
2. For each fixture input, compare Cast's rendering with the builder's output, byte for byte.
3. Switch the product to the rendering only when every role matches, then remove the builders.
4. From 0.3.0, run `rolecast check` at the product's gate, so the protocol and the tools can't drift apart again.

Cast's own proofs follow these steps for Kurvball's idea pre-fill (0.2.0) and a private harness's briefs (0.3.0). This
guide gets its full steps with the library.
