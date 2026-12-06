---
title: Versions and releases
description: What counts as a breaking change in Cast, and how a version is released.
type: reference
---

Cast follows [semantic versioning](https://semver.org/spec/v2.0.0.html). Products compare what it renders byte for
byte, so its public API is wider than its exports:

- **the renderings**: every byte each target renders for a role and an input, and every hash;
- **the library's exports** from `@kurvball/cast`;
- **the command**, `rolecast`, its options and its exit codes;
- **the JSON outputs**, as `schema/v1/` describes them;
- **the config**, `cast.config.ts`.

A rendering or a hash that changes for the same role and input is a major release, unless it fixes a rendering that
was wrong; then the changeset says which renderings change. A JSON shape that changes is a major release and a new
schema folder, `schema/v2/`.

Each version is a tag `vX.Y.Z`, a version of `@kurvball/cast` on npm, published with provenance, and a GitHub Release
with the package's tarball.
`RELEASING.md` in the repository says how a release and a hotfix go.
