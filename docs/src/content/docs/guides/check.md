---
title: Cast at a gate
description: Run rolecast check in CI, so a role's text and its tools can't drift apart, and a changed role gets a new version.
---

`rolecast check` checks every role without calling a model, over the text each of its examples renders. It exits 1 on
an error, and lists the warnings.

```yaml
- run: pnpm exec rolecast check
```

## Errors

| Rule              | Fails when                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `undeclared-tool` | A role's text names a tool another role declares and this one doesn't                      |
| `contract-tool`   | A contract ends with a tool the role doesn't declare                                       |
| `no-example`      | A role has per-project or per-run sections and no example                                  |
| `unstable`        | Rendering an example twice gives different bytes                                           |
| `refused-keyword` | A Messages API role sends a schema with a keyword the API refuses; give a `providerSchema` |
| `unraised`        | A role's hash changed and its version didn't                                               |
| `lowered`         | A role's version is older than the lock's                                                  |

## Warnings

| Rule              | Says                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------ |
| `unnamed-tool`    | A declared tool the text never names                                                 |
| `outside-text`    | A section carries outside text, and no rules section says outside text is data       |
| `order`           | A fixed or per-project section comes after a per-run one                             |
| `provider-schema` | A `providerSchema` whose properties, required fields or types differ from the schema |

A tool name with `_` or `-` matches as a whole word. A one-word name such as `wave` matches only inside backticks, so
ordinary prose doesn't trip it. `cast.config.ts` can list names never to look for: `check: { ignoreToolNames: [...] }`.

## The lock

`rolecast check --lock` writes `cast.lock.json` when nothing fails. Commit it. From then on, a role whose hash changes
without a new version fails `check` with `unraised`: raise the version, then lock again.
