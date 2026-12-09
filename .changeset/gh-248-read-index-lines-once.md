---
"@jjloneman/okf-tools": patch
---

`okf index`, and `okf check`'s index rules, read an index in time linear in its line count, so a very large index, past some 16,000 lines, no longer slows to seconds or minutes. A tag index that a byte order mark opens, after the frontmatter, is now read and rewritten like any other, rather than left as is while the records it links to were listed again below it.
