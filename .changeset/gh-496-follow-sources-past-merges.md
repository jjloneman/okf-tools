---
"@jjloneman/okf-tools": patch
---

Follow a cited file that was renamed, moved or split in a history with a merge commit, as in a linear one. Before, one merge anywhere in the history, such as `main` merged into a branch or the merge commit GitHub makes for a pull request, turned that off: `T007` asked for a new sign-off though the code was the same, `T008` didn't name the new path, and `okf format` couldn't fix it. Now each file is compared with the record's re-stamp or sign-off that has every other in its history. When two never saw each other, or a merge dropped the newest, a rename is still noted until the record's next sign-off. A merge that only kept both sides' stamps also no longer counts as a check of the record, so you may see new `T007` notices for a change to a cited file that neither side's sign-off saw. They're notices, so they fail no check: read the change, then sign the record off again with `okf verify`.
