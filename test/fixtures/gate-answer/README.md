# The gate answer, for the tests

`answer.schema.json` is the gate answer every Kurvball tool prints with `--gate`: the `$defs.answer` of
`https://marquee.kurvball.ca/schema/v1/check.schema.json`, taken at its commit `1eae305`, with the `annotation` and
`link` it refers to. The tests check that `rolecast check --gate` prints an answer that schema accepts. Cast depends on
no other tool: only this copy of the JSON shape is here.
