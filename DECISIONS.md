# Decisions

Each line is a decision a person made: its date, its owner, the area it covers, and its kind when it is not a plain
decision. Add a line only on a person's word. `ashlar brief` gives each agent the ones for its area. The reasons are in
[docs/plans/v1.md](docs/plans/v1.md).

- 2026-12-03 @daguenette [*] owner: @daguenette
- 2026-12-03 @daguenette [*] Cast gives every agent one versioned definition of what it is told, and renders it exactly for the Claude Code CLI, the Messages API or a fake. It runs nothing: no loop, no model call, no tool, no budget.
- 2026-12-03 @daguenette [*] Cast is MIT, © 2026 Kurvball, and is built to go public in place: it passes every Ashlar rule with no baseline, from its first commit.
- 2026-12-03 @daguenette [*] Ashlar supplies area knowledge and Rehearse owns comparison. Cast requires neither, and neither requires Cast; only JSON crosses.
- 2026-12-06 @daguenette [*] The package is published to npm as `@kurvball/cast`, through trusted publishing with provenance; each GitHub Release still carries the tarball.
