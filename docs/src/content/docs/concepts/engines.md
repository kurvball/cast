---
title: Renderings and engines
description: The five targets Cast renders for, what each gives, and what stays the product's.
type: concepts
sidebar:
  order: 2
---

A rendering is what one engine takes, in that engine's own form. Cast renders for five:

| Target        | Gives                                                       | The product then                                 |
| ------------- | ----------------------------------------------------------- | ------------------------------------------------ |
| `claude-code` | The first message, the arguments, and maybe a system prompt | Starts `claude`, runs its MCP server, watches it |
| `agent-sdk`   | The prompt, and the options the Agent SDK's `query()` takes | Calls `query()` with its own process options     |
| `messages`    | The request and the body                                    | Sends it, runs the tool loop, meters it          |
| `fake`        | The text by placing, the tools, the contract                | Plays a script against it in tests               |
| `skill`       | A `SKILL.md`: the name and description, then the text       | Writes it where agents find skills               |

Every rendering carries the role's id, version and hash, a hash per section, and the hash of what the engine gets.

What Cast never does is part of the design: it calls no model, runs no loop, runs no tool, opens no port, and holds no
budget. Each engine's own form is kept, with `native` options for what the shared parts can't say, rather than one
shape squeezed over all of them.
