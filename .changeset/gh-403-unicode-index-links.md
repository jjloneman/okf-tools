---
"@jjloneman/okf-tools": patch
---

`okf index` no longer lists a record twice on macOS when a record line spells its name decomposed (NFD): it rewrites the line in the record's own spelling, which `okf check`'s index rules read the same way, and `okf mv` drops such a line from the index the record leaves.
