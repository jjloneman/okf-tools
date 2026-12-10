---
"@jjloneman/okf-tools": minor
---

**Breaking:** a sign-off from GitHub now refuses a record when a file its `sources` cite changed after its draft review comment was written, so a change the comment never showed isn't signed over. `okf-check.yml` names the commit each review comment was written for on a hidden line before its marker, and moves it only when the record changes; to sign the record off, check it against the changed file, re-stamp it with `okf touch`, and push. Update `okf-check.yml` to the same release as `okf-sign-off.yml`: a sign-off now refuses a review comment from an older OKF check, which names no commit. The first OKF check run on an open pull request adds the commit to each of its review comments once.
