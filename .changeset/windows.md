---
'@kurvball/cast': patch
---

Cast runs on Windows, and CI checks it there: `pnpm install` and `pnpm build` no longer call POSIX shell commands, the role files that `rolecast list`, `check`, `import` and the gate print use `/` on every system, and the gate finds its base checkout under a temporary folder with a short Windows name. The repository's `.gitattributes` keeps every text file's line ends as LF, so a Windows checkout renders the same bytes.
