---
"@jjloneman/okf-tools": patch
---

Add a box to each record on the dashboard issue, off by default, so a signer can verify a record by checking its box, in a web browser or the GitHub mobile app. Records verified this way wait on one pull request, from the branch `okf-sign-off/dashboard`, which the new `okf sign-off --dashboard` keeps and takes a record off again if it changes before you merge. To turn it on, set `checkbox: true` and `environment` in `okf-dashboard-caller.yml`, then run `okf init`, which adds the trigger and secrets it needs. It uses the same GitHub App as `okf-sign-off.yml`.
