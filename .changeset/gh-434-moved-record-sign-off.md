---
"@jjloneman/okf-tools": patch
---

`okf check`'s `T006 unstamped-change` now judges a record's body against the base record its sign-off came from, wherever it was, so a signed-off record moved and edited on a branch fails, however it was moved, and two records signed off together and swapped no longer each fail.
