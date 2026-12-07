---
"@jjloneman/okf-tools": patch
---

A git call that fails without printing anything now names the signal that stopped git or the status it exited with, not only Node's `Command failed` message, in every reason that quotes git's own error, such as reading a record's history or the files git tracks.
