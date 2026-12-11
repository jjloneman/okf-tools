---
"@jjloneman/okf-tools": minor
---

With `sign-off-comment: true`, `okf-check.yml` now posts an `OKF drafts` commit status on the pull request's head: `failure` while a draft waits for a sign-off or `/okf leave-draft`, `success` once none does, and `error` when the run couldn't count. Require it from GitHub Actions in a ruleset to block a merge while drafts wait. A `/okf leave-draft` comment now writes who left each record on its line in the sign-off comment, rather than resolving its review thread, and posts the status at once; `/okf verify all` skips a record left that way, while naming it signs it. Grant the job that calls `okf-check.yml` `statuses: write`, and the one that calls `okf-sign-off.yml` `pull-requests: write` and `statuses: write`, or their runs fail.
