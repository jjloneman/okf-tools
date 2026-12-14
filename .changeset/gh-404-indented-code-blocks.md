---
"@jjloneman/okf-tools": minor
---

Read indented code and link reference definitions as CommonMark does, in `okf check`'s trivial-edit reading and in what `okf mv` and `okf migrate` rewrite. An indented code block now keeps its lines and their indentation, so `T006` fails a change to it under a current sign-off, as it does for fenced code; indented code in a list item keeps only what's past the item's indentation, so a formatter that re-indents the list still passes. A line that only looks like a link reference definition inside a paragraph, such as `[a]: a.md` right after a line of text or a footnote, is text: `okf mv` and `okf migrate` no longer rewrite it, nor a link-shaped text inside indented code, so each rewrite they make keeps the record's sign-off. `W115` still reads both as links for now.
