---
"@jjloneman/okf-tools": minor
---

`okf-check.yml` and `okf-sign-off.yml` declare `permissions: {}` at the top, and `okf-check.yml`'s `💬 OKF sign-off comment` job asks for `contents: read`, `pull-requests: write` and `statuses: write` itself, so OpenSSF Scorecard's Token-Permissions check can score them. Declare all three on the job that calls `okf-check.yml`, even without `review-comments`: GitHub fails the whole run before it starts when a called job asks for more than its caller grants, even a job that would be skipped. The writes reach only the comment's job, which runs only with `review-comments`, on a same-repo pull request. Callers of `okf-sign-off.yml` change nothing.
