# Marquee's gate answer, for the tests

`answer.schema.json` is the `$defs.answer` of Marquee's `schema/v1/check.schema.json` at commit `1eae305`, with the
`annotation` and `link` it refers to, so the tests can check that `rolecast check --gate` prints an answer Marquee
reads. Cast doesn't depend on Marquee: only this copy of its JSON shape is here.
