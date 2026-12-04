---
title: cast.config.ts
description: The config rolecast reads, and how it finds the project's roles.
---

`rolecast` looks for `cast.config.ts` (or `.mts`, `.js`, `.mjs`) in the folder it runs in, then in each folder above.

```ts
import { defineConfig } from '@kurvball/cast';

export default defineConfig({
  roles: ['roles/*.ts'],
  lock: 'cast.lock.json',
});
```

| Key     | Means                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------ |
| `roles` | Role modules or glob patterns, from the config's folder. Every exported role in each module is a role. |
| `lock`  | The lock file, `cast.lock.json` by default.                                                            |
| `check` | From 0.3.0: `{ ignoreToolNames: [...] }`, names `check` never looks for in text.                       |

Two roles with one id are refused. A key Cast doesn't read, or a value of the wrong type, gets one line saying which
and what is wrong.

## TypeScript Node can't strip

Node 22.18 strips the types of plain TypeScript. A project whose TypeScript it can't strip (parameter properties,
enums, `./x.js` imports of `.ts` files) runs `rolecast` with its own loader, through Node's own option:

```sh
NODE_OPTIONS='--import tsx' pnpm exec rolecast list
```

Or its config names built role modules, such as `dist/roles/*.js`.
