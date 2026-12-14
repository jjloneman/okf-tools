---
"@jjloneman/okf-tools": patch
---

`okf mv` now rewrites a link or path field that spells the moved record's name in another Unicode form, such as a decomposed `café.md`, where the disk finds that spelling as the record's own file, as macOS does, so the link no longer dangles after the move and an index line keeps the lines indented under it. Such a path field in a block scalar, or beside a YAML anchor, now refuses the move, as one spelled like the record does.
