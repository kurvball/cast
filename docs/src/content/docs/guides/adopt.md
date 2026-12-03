---
title: Adopt Cast
description: How a product moves its existing prompt builders onto Cast without changing a byte of what its agents are told.
---

A product that already briefs agents moves to Cast one role at a time, and proves each move changed nothing:

1. Write the role with the builder's own sentences, in the builder's order.
2. For each fixture input, compare Cast's rendering with the builder's output, byte for byte.
3. Switch the product to the rendering only when every role matches, then remove the builders.
4. Run `rolecast check` at the product's gate, so the protocol and the tools can't drift apart again.

Cast's own proofs did this for a desktop harness's 13 briefs and for Kurvball's idea pre-fill request. This guide gets
its full steps with the library.
