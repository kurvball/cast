---
title: Test with the fake engine
description: Play a scripted run against a role, with no model, and get the same run record every time.
type: guides
sidebar:
  order: 4
---

The fake engine plays a **fake script** against a role: tool calls, then an answer or a failure. It calls no model and
runs no tool. It checks each step against the role, and returns a run record.

## A script

`scripts/finishes.json`:

```json title="scripts/finishes.json"
{
  "v": 1,
  "start": "2026-12-03T10:00:00.000Z",
  "stepMs": 30000,
  "usage": { "inputTokens": 5200, "outputTokens": 840 },
  "steps": [
    { "call": "share_plan", "input": { "steps": ["Add a sort by date", "Test it"] } },
    { "call": "hand_in", "input": { "summary": "The list sorts by date.", "proof": "pnpm test" } }
  ]
}
```

- A `call` names a tool and its input. The tool must be one the role declares, and the input must meet its schema.
- An `answer` is a final answer, for a role whose contract is a schema.
- A `fail` ends the run with a code of your own, such as `timeout`.
- A role whose contract ends with a tool is answered when the script calls that tool.
- `start`, `stepMs` and `usage` make the record's times and usage, so two plays give the same record.

## Play it

The following command plays the script against the developer role.

```console title="Terminal"
$ pnpm exec rolecast play developer --script scripts/finishes.json
 1  calls share_plan
 2  calls hand_in
developer answered on the fake engine, 2 tool calls, rendering 5e946af515d5.
```

It exits 1 when the run fails, and says why on the step that failed: `unknown_tool`, `schema`, `wrong_tool`,
`no_answer` or `after_end`.

In a test:

```ts title="src/developer.test.ts"
import { play, readScript } from '@kurvball/cast';

const result = play(developer, input, readScript(script));
expect(result.record.outcome).toBe('answered');
```

## The run record

A run record is content-free: no text the agent was told or wrote. It holds the role's id, version and hash, the
rendering's hash, the engine, model and effort, start and end, usage, each tool call as its name and the hash of its
input, the outcome and the failure codes. `schema/v1/run.schema.json` describes it, and a product can write the same
shape for its real runs.
