---
"@jjloneman/okf-tools": minor
---

Let a pull request sign off again a signed-off record whose cited file changed, as `okf verify` does in a terminal. The sign-off comment lists each such record as "verify again", naming the files and who verified it last, and `/okf verify` and the checkbox sign it off again; it never counts toward the `⏳ OKF drafts` status, and `/okf leave-draft` leaves only drafts. `okf check --format json`'s `T007` findings name the commit that changed the cited file, the record's last sign-off and the cited files, so its `schemaVersion` is now 4. `okf sign-off`'s refusal of a record whose cited file changed after the comment listed it no longer asks for a re-stamp: the next OKF check lists it again at the head. The checkbox's label now reads `Verify every record marked "not verified" or "verify again"`, and `okf-sign-off.yml` still runs on a tick of the old label, so a comment posted before the upgrade keeps working.
