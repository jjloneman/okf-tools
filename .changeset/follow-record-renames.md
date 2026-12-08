---
"@jjloneman/okf-tools": patch
---

`okf check`'s `T007` follows a record moved with no change, such as with `git mv`, committed or not, so the move neither warns about its sources nor hides a change to one from before it.
