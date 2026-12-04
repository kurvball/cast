---
title: Load roles Node can't strip
description: Run rolecast over role modules whose TypeScript Node can't strip, with your own loader or built modules.
sidebar:
  order: 10
type: guides
---

Node 22.18 runs plain TypeScript by stripping its types. Some TypeScript can't be stripped: parameter properties,
enums, namespaces, and `./x.js` imports of `.ts` files. When a role module, or anything it imports, holds such code,
`rolecast` can't import it, and says which module and why.

1. Use the loader your project already runs its TypeScript with, such as `tsx`, or a register hook of your own.
2. Give it to Node through its own option, so `rolecast` and every module it imports load through it.
3. Run the same command at your gate.

The following command lists the roles through `tsx`:

```sh title="Terminal"
NODE_OPTIONS='--import tsx' pnpm exec rolecast list
```

Every other command works the same way, `check` at a gate included.

## Or name built modules

A project that builds its TypeScript can point `cast.config.ts` at the built role modules, such as
`roles: ['dist/roles/*.js']`. Build before you run `rolecast`, so it reads what you ship.

## How Cast's own proofs do it

Cast's proofs load two products' code from source, whose TypeScript Node can't strip. They register their own hooks
through `NODE_OPTIONS='--import <their register module>'`, and run `rolecast list` and `rolecast check` over those
products' roles that way.
