---
"@jjloneman/okf-tools": patch
---

`okf mv --stub` leaves a short deprecated record at the moved record's old path, whose `superseded_by` names the new one, as OKF v0.3 §5.4 suggests, so links from outside the repo keep working. `okf merge-driver` stops a merge when one side left a stub and the other changed the record, naming the path it moved to, and `okf check`'s `T006` still judges the moved record by the sign-off it came with.
