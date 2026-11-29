---
"@jjloneman/okf-tools": minor
---

`okf review-comments` words a draft's comment for a person: a `NOTE` alert holding a plain heading and why the record is a draft, in the order things happened; then labeled bullets for the last sign-off, when the record was marked as changed and by whom, the recorded reason, and what the branch changed, with times in words; then two steps, sign off again with `okf verify`, or reply `🚫 Intentionally leaving this record unsigned.` and resolve the thread, or the first step alone under `okf.drafts: block`. A resolved thread's comment leads with a plain quote linking the commit, and folds the original report away, in the past tense and without its steps. `T001`'s message runs in the same order, and its finding carries each fact in a new `draft` field, so `okf check --format json`'s `schemaVersion` is now 3.
