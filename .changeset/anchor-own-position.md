---
"@jjloneman/okf-tools": patch
---

`okf check` reports an anchor set twice on the line of its own second `&`, read from the parser's tokens, never on a comment that names the anchor or on a key's anchor of the same name.
