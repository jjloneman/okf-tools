---
"@jjloneman/okf-tools": patch
---

Sign records off from a `/okf verify all` or `/okf verify <paths>` comment on a pull request, through the reusable `okf-sign-off.yml` workflow's new `commands` input and its caller's `issue_comment` trigger; the run reacts to the comment with the outcome.
