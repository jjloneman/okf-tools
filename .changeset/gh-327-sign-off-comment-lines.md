---
"@jjloneman/okf-tools": minor
---

A sign-off from GitHub now checks each record against the sign-off comment that `okf-check.yml`'s `review-comments: true` keeps. The comment gains a hidden line for each record ready to sign off, naming its text and the commit it was first listed at, and a sign-off signs only what a line shows, from before the person asked. It trusts the comment only while no one but the OKF check ever edited it, by its whole edit history, except for an edit that only ticks or unticks the sign-off checkbox; the next OKF check replaces a comment someone else edited. Update `okf-check.yml` to the same release as `okf-sign-off.yml`, then run the OKF check on each open pull request: a comment from an older OKF check has no lines, so it signs nothing until then.
