---
'@kurvball/cast': minor
---

rolecast check --gate --since <ref> --announce-from changesets fails each role added, changed or removed that no changeset the change adds announces with a `cast: <role>` line in an `announce` block, as Rehearse's changeset format says. A line Cast can't read is an error on its changeset line. Cast's own changelog and release notes drop the announce blocks.
