---
title: Knowledge from Ashlar
description: Fill a role's knowledge part with what Ashlar knows about the area an agent will change.
sidebar:
  order: 6
type: guides
---

[Ashlar](https://github.com/kurvball/ashlar) keeps what is true of each area of a codebase: who owns it, the rules
that apply, what people decided, what nobody has written down yet. `ashlar brief <paths>` prints what an agent needs
before it changes those files. Cast doesn't run Ashlar and doesn't require it: a product runs it and puts the text in a
knowledge section.

```ts title="roles/developer.ts"
export const developer = role({
  id: 'developer',
  version: 4,
  told: [
    identity('You make one change to a codebase, then hand it in.'),
    knowledge.run((input: DeveloperInput) => input.areaBrief, { name: 'area-brief' }),
    task.run((input: DeveloperInput) => input.change),
  ],
  examples: [{ name: 'billing', input: { areaBrief: '# billing-api\n…', change: '…' } }],
});
```

In the product:

```ts title="src/start-session.ts"
const areaBrief = execFileSync('pnpm', ['exec', 'ashlar', 'brief', ...files], { encoding: 'utf8' });
const { firstMessage, args } = render(developer, { areaBrief, change }, 'claude-code', {
  'claude-code': { launch },
});
```

The brief changes with the files an item touches, so it is a per-run section here. A brief for a whole project would be
per project. Either way it is outside text the product didn't write; Ashlar's own text says what to do with it.

Cast reads the brief as text and nothing more. A reader of `ashlar brief --json` may come when a product needs one.
