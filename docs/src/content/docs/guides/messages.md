---
title: Render for the Messages API
description: What the messages rendering holds, key by key, and how to fit it to a product that builds its own request.
type: guides
sidebar:
  order: 2
---

`render(role, input, 'messages')` returns a `request` and a `body`, and sends neither.

## The request and the body

- **`request`**: `messages`, `system`, `thinking`, `output_config`, `tools`, in that order. Some products build this
  part themselves and add the settings in a separate step, such as a metered dispatch that picks the model from a
  policy.
- **`body`**: the request, then `model`, the role's native options in their own order, and `max_tokens`. This is what
  an SDK's `messages.create` or `messages.stream` takes.

Inside, each object keeps one order: a message is `{content, role}`, a text block `{text, type}`, a
tool `{description, input_schema, name, strict?}`, the output config `{format, effort}`, the format
`{schema, type}`. A schema the role gives is sent exactly as given. Rendering the same role and input twice gives the
same bytes.

## Where each key comes from

| Key             | From                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `messages`      | The per-run sections, joined by the role's `join`, then its `end`, as one user turn             |
| `system`        | The fixed and per-project sections, joined by `join`; left out when there are none              |
| `thinking`      | The render options, or `defaults.thinking`: `'adaptive'` becomes `{type: "adaptive"}`           |
| `output_config` | The contract's schema as `format` (unless `mode: 'prompt'`), then the effort                    |
| `tools`         | The role's tools                                                                                |
| `model`         | The render options, or `defaults.model`; a rendering with none is refused                       |
| native options  | `native.messages`, such as `{ inference_geo: 'us' }`; one that would replace a field is refused |
| `max_tokens`    | The render options, or `defaults.maxTokens`; a rendering with none is refused                   |

## Schemas the API refuses

`output_config.format` takes a subset of JSON Schema: no `minLength`, `maxLength`, `pattern`, `minimum`, `maximum` and
a few more. When a contract's schema uses them, give the schema to send as `providerSchema`, and keep the full one as
`schema`: `validate` checks answers against `schema`, and the API is sent `providerSchema`.

```ts title="roles/summary.ts"
contract: { schema: fullSchema, providerSchema: supportedSchema },
```

## Groups, and what Cast won't render

Each top-level item goes either to `system` or to the user turn. A `group` that mixes per-run sections with fixed or
per-project ones is refused for the Messages API: split it into two top-level items.

`native.messages` adds fields Cast doesn't render, such as `inference_geo`. It can't replace one Cast renders:
`messages`, `system`, `thinking`, `output_config`, `tools`, `tool_choice`, `model` and `max_tokens` are refused there.
Cast doesn't render `tool_choice` or cache breakpoints in this version.

## The rendering's hash

The rendering's `hash` is the SHA-256 of the body's exact JSON bytes, `JSON.stringify(body)`, the bytes it gives. A
change in key order, even inside a schema, changes it.

## Render options

Render options win over the role's defaults. The following call renders with another model, effort, limit and thinking.

```ts title="src/send.ts"
render(role, input, 'messages', {
  messages: { model: 'claude-sonnet-5-5', effort: 'medium', maxTokens: 2000 },
});
```

From the command, the same options go in the input file: `{"v": 1, "input": …, "options": {"messages": {…}}}`.
