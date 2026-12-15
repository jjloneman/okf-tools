---
"@jjloneman/okf-tools": patch
---

A record moved and edited in one commit, or moved with `okf mv --stub`, is now followed back to its sign-off at its old path. `okf diff` used to take the commit that moved it for the sign-off and say the record was unchanged; it now shows what changed since the signer read it, or the whole record when it can't tell which record it came from. `okf check` keeps a `T007` notice that a cited file changed before the move, so `okf status`, `okf verify --changed` and the sign-off comment list such a record to verify again.
