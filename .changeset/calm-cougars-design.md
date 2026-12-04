---
'@kurvball/cast': minor
---

Breaking: the docs move to https://cast.kurvball.ca, and each JSON Schema's `$id` moves with them to https://cast.kurvball.ca/schema/v1/<name>.schema.json, where the docs site serves it. A tool that resolves a schema by its old `$id` resolves it by the new one.
