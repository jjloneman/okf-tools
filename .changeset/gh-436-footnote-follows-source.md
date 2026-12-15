---
"@jjloneman/okf-tools": patch
---

`okf check` keeps a record's sign-off when a footnote only follows its source: `T006` no longer fails a claim's footnote moved to the entry that cites the code now, or a path rewritten in a footnote's definition, after a rename or a module split `T007` and `T008` already follow. Every claim that used the old label must move, and any other word changed or lost in a definition still fails. `okf format` now rewrites the old path in a renamed source's footnote definition, as it does in the entry's `title`. `okf guide` and the agent block say so, so run `okf init` again to refresh the block.
