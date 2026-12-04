---
title: Kurvball's idea pre-fill
description: How Cast renders, byte for byte, the Messages API request behind Kurvball's idea pre-fill, from a role Kurvball would write.
type: examples
sidebar:
  order: 1
---

[Kurvball](https://www.kurvball.ca) is where a team agrees on what to build. When someone captures a new idea in a few
words, Kurvball's idea pre-fill asks Claude Haiku for a title and a description. Its code builds that request in two
steps: a provider renders the request, and a metered dispatch adds the model, the region and the output limit from a
policy.

## The role

As a Cast role, the pre-fill has five fixed lines (one identity, three protocol, one rule), a per-run section that
writes the idea and its context as JSON, and Kurvball's own projection of its output schema. Its words stay
Kurvball's, so this page shows the role's shape, with a name in place of each line.

```ts title="roles/idea-prefill-summary.ts"
export const ideaPrefillSummary = role({
  id: 'idea-prefill-summary',
  version: 1,
  told: [
    identity(WHO_IT_IS),
    protocol(HOW_TO_WRITE_THE_TITLE),
    protocol(HOW_TO_WRITE_THE_DESCRIPTION),
    rules(WHAT_NOT_TO_INVENT),
    protocol(HOW_TO_ANSWER),
    task.run(
      (input: IdeaPrefillInput) => JSON.stringify({ context: contextOf(input), instruction: INSTRUCTION }),
      {
        outside: true,
      },
    ),
  ],
  join: '\n',
  contract: { schema: summarySchema, providerSchema: anthropicSupportedSchema(summarySchema) },
  defaults: { model: 'claude-haiku-5-5', effort: 'low', thinking: 'adaptive', maxTokens: 2000 },
  native: { messages: { inference_geo: 'us' } },
  examples: [/* the worker test's idea, and a report sent from a screen */],
});
```

## The result

A proof runs Kurvball's own writer, provider and dispatch from a fresh clone, with nothing installed in it, and
compares what they build with Cast's rendering of the role, for five ideas: one from the worker's test, a report with a
screen and a route, an empty report, text with accents and emoji, and lines with quotes.

| What is compared                                         | Result           |
| -------------------------------------------------------- | ---------------- |
| The request the provider renders (`request`)             | Same bytes       |
| The body the dispatch hands to the SDK (`body`)          | Same bytes       |
| Cast's hash and the SHA-256 of Kurvball's body           | Equal            |
| A fake play that answers, and one that breaks the schema | Answered, failed |

`rolecast check` finds one thing to look at: the role carries outside text, the idea, and none of its lines tells the
model that this text is data. [Cast at a gate](/guides/check/) says what each rule means.
