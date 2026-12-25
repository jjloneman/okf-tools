---
"@jjloneman/okf-tools": patch
---

`okf dashboard` now reads what changed in all the records on its list in a few git calls, instead of about eleven for each record edited since its sign-off. With 100 such records, a run starts 20 git processes where it started 1,110. In a history with a merge, each listed record still adds one. The list, its reasons and its diffs are the same.
