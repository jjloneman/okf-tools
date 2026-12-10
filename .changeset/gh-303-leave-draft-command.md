---
"@jjloneman/okf-tools": patch
---

A `/okf leave-draft all` or `/okf leave-draft <paths>` comment on a pull request now leaves its drafts as drafts, answered by `okf-sign-off.yml` with `commands: true` and no change to the caller: for a signer who asked, by the same checks a sign-off runs, it replies in each record's review comment with the note, naming them, and resolves it. Each review comment and the sign-off comment give the line to post, and the sign-off comment says which commit its list is as of.
