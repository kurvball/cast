---
title: Library API
description: What @kurvball/cast exports, and what each export does.
---

```ts
import {
  role,
  identity,
  protocol,
  rules,
  knowledge,
  task,
  group,
  tool,
  render,
  validate,
} from '@kurvball/cast';
```

| Export                                           | What it does                                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `role(spec)`                                     | Makes a role and computes its hash; refuses a malformed one in plain words                  |
| `identity`, `protocol`, `rules`                  | A fixed section from text; `.project(fn)` and `.run(fn)` for a function                     |
| `knowledge`, `task`                              | The same; usually `.project(fn)` and `.run(fn)`                                             |
| `group(join, sections)`                          | Sections joined by their own separator                                                      |
| `tool({name, description, inputSchema, strict})` | A tool, described once                                                                      |
| `render(role, input, target, options)`           | The role for one engine; sends nothing. `target`: `'claude-code'`, `'messages'` or `'fake'` |
| `play(role, input, script)`, `readScript(json)`  | Plays a fake script on the fake engine; returns each step and the run record                |
| `checkRoles(roles, lock, options)`               | What `rolecast check` runs, as a function                                                   |
| `toolsOf(role)`                                  | The role's tools, for a product's MCP server                                                |
| `readLock`, `writeLock`, `lockStateOf`           | The lock file                                                                               |
| `validate(role, answer)`                         | Whether an answer, or a final tool call, meets the contract                                 |
| `defineConfig(config)`                           | Types `cast.config.ts`                                                                      |
| `canonical`, `hashOf`, `sha256`                  | The canonical JSON and hashes Cast uses                                                     |
| `CastError`                                      | What Cast throws; its `code` is the refusal's code                                          |
| `VERSION`                                        | Cast's version                                                                              |

Each section helper takes options: `name`, `outside` and `outsideIsData`.
