---
"@jjloneman/okf-tools": patch
---

When a merge leaves a record with no sign-off that holds it, because the two sides between them revoked every one, `okf merge-driver` now keeps `status: draft` when either side has it. Before, your side's `status: stable` won, so merging a branch that revoked a record's sign-off left the record `stable` with no sign-off. A record no one ever signed off merges as before, and so does one where neither side is a `draft`, such as when two signers each revoked their own sign-off on their own branch: it stays `stable` with no sign-off.
