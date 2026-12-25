---
"@jjloneman/okf-tools": patch
---

Make `okf sign-off --dashboard` faster when boxes are checked one at a time, and `okf sign-off` faster on a sign-off comment with many records and edits: each revision of the history is now scanned once, however many records it lists, not once for each record.
