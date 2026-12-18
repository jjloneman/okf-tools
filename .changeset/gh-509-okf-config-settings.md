---
"@jjloneman/okf-tools": patch
---

`okf config` now edits every setting but `skip`: `bundles add|remove <folder>`, `exclude add|remove '<glob>'`, `signers add <login> <actor>` and `signers remove <login>`, `drafts`, `style` and `verifiedBy set <value>`, and `rules set <rule> off|warn|error`. Each edit is read back as `okf verify` reads the config before it's written, so it refuses what `okf verify` would, with the same message, and commits nothing.
