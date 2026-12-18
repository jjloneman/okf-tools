---
"@jjloneman/okf-tools": patch
---

Read the okf settings from `okf.config.json` at the repo root, JSON with comments and trailing commas, as well as from the `okf` key of `package.json`; a repo keeps them in one or the other, and every command, the GitHub sign-off included, refuses settings in both. `okf init` writes where the repo keeps them, and in a repo with no `package.json` it starts an `okf.config.json` that names the `schema.json` the package now ships. The agent block and the skills now say "the okf config", so `okf init --check` reports them stale until `okf init` runs again.
