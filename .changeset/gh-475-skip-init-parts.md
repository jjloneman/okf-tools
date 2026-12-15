---
"@jjloneman/okf-tools": patch
---

Let a repo leave out the parts of `okf init` it doesn't use. `okf init --skip <part>` takes `agent-block`, `merge-driver` or `skills`, repeated for more than one, and saves the choice as `okf.skip` in `package.json`. Every later `okf init` and `okf init --check` then leaves those parts out and says so, so a repo can keep only the workflow callers and still catch one that's out of date. It deletes nothing, and names each file that still holds a skipped part.
