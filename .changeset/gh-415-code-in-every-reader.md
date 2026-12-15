---
"@jjloneman/okf-tools": patch
---

Read code as CommonMark does in every reader: a fence inside a list item or a blockquote, as Prettier writes one at `tabWidth: 4`, and indented code inside a blockquote are now code to `okf mv`, `okf migrate` and `T006`, which leave links in them alone, and both, with any indented code, are now code to `W115`, `H014`, `okf format` and the spec checks too. `W115` no longer warns about a link in code, nor about a line that only looks like a link reference definition inside a paragraph, so it reads the same links `okf mv` and `okf migrate` rewrite, and `H014` leaves an issue number in either as it is. A fenced line keeps what's past its container's indentation and the fence's own, so a list re-indented with its fence still reads as a trivial edit under `T006`.
