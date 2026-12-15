---
"@jjloneman/okf-tools": patch
---

Read three more edges of Markdown as CommonMark does, the same way in `W115`, `H014`, `okf format`, `okf mv` and `okf migrate`. A link reference definition whose target is on the line after its label, `[a]:` then `b.md`, is now checked, counted as a link and rewritten, and its target is never taken from a line that starts a block of its own, such as a quote, nor cut short where inline code is part of it; an indented line right after a definition is text, not code. An HTML block such as `<div>` now starts even right after a line of text, while a line of one other tag, such as `<span>`, doesn't. And an HTML block inside a blockquote or a list item ends where the quote or the item does, so what follows it is read again.
