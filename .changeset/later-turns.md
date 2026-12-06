---
'@kurvball/cast': minor
---

A role can name its later turns: `turns: { name: turn({ told, join?, end?, fresh?, examples? }) }`, for what its agent hears after the first turn. `renderTurn(role, name, input, target)` and `rolecast render <role> --turn <name>` (and the MCP render tool's `turn`) render one. A turn that continues the conversation, such as a person's correction, renders only what the host sends: `message` for `claude-code`, `messages` and `fake`, `prompt` for `agent-sdk`, with no `end` unless the turn gives one. A turn with `fresh: true`, such as a new conversation seeded with the notes the last one left, renders as a first turn from its own `told`, with `turn` after `role`. The role's hash covers each turn, `toldLink` records `turn`, `rolecast check` reads each turn and names it in its findings, `rolecast list --json` lists the turns, and the gate's told diff shows each turn example that changed. A role with no turns keeps its hash and its renderings.

```announce
rehearse: contracts/render-turn.rehearse.yaml — new: a turn that continues the conversation, in the messages form
rehearse: contracts/render-turn-fresh.rehearse.yaml — new: a turn that starts fresh, in the agent-sdk form
rehearse: contracts/list-turns.rehearse.yaml — new: list --json with a role's turns
```
