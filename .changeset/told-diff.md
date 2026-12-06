---
'@kurvball/cast': minor
---

`rolecast diff --since <ref>` prints, as Markdown, what each agent is told that changed since a commit, in full: each role added, changed or removed with its versions, then a diff of each example whose text changed, a later turn's named by its turn. A release can attach it, with `--since` the last release's tag, so each release carries the diff of what every role is told, which only a pull request's gate showed before. A role added or removed shows each of its examples' text in full. It compares as `check --gate --since` does, and writes nothing. Cast's own GitHub Releases now carry `told-diff.md` for the roles in its `examples` folder, which compares their words. The shipped agent skill names `rolecast diff` and `render --turn`.
