---
"@jjloneman/okf-tools": patch
---

`okf check --fix` no longer quotes an unquoted `title` or `description` that a ` #` cuts short, which kept only its first part: `text-quoted` (`H015`) now reports it, in a record or in its `sources`, and says to quote the whole text by hand.
