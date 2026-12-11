---
"@jjloneman/okf-tools": patch
---

A record whose frontmatter fences can't be read no longer slows `okf check`, `okf verify` and the other commands that explain it when a line holds a long run of spaces or tabs: the blanks around each line are now trimmed in linear time, where a record with 100,000 tabs on one line took about 16 seconds.
