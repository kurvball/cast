---
title: Hashes and versions
description: What each hash Cast computes covers, what it can't see, and how the lock ties a role's hash to its version.
---

Every hash is SHA-256, in lowercase hex, over canonical JSON (keys sorted, no whitespace) or over a text's UTF-8 bytes.

## Three hashes in every rendering

- **The role's hash** says which definition rendered it.
- **A hash per section** says which section's text changed.
- **The rendering's hash** covers what the engine gets. For the Messages API it is the hash of the body's canonical
  JSON, the same form a request ledger keeps.

## What the role's hash covers

A fixed section is hashed as its text. A per-project or per-run section is a function, and a function can't be hashed
by what it would say. So the role's hash covers:

- its id, version, joins and ends;
- its fixed text, each section's part, stability and name;
- its tools, contract, defaults and native options;
- the text each of its examples writes.

That has a limit, said plainly: a word changed in a branch no example takes doesn't change the hash, and an example
changed with no word changed does. Give a role one example for each way its functions branch, and a hash then sees
every word.

## The lock

`cast.lock.json` records each role's id, version and hash. `rolecast list` shows each role's state against it:

| State      | Means                                             |
| ---------- | ------------------------------------------------- |
| `locked`   | As the lock holds it                              |
| `new`      | Not in the lock yet                               |
| `raised`   | A new version, ready to lock                      |
| `unraised` | The hash changed and the version didn't: raise it |

From 0.3.0, `rolecast check` fails on `unraised`, and `rolecast check --lock` writes the lock.
