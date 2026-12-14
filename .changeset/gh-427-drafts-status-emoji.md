---
"@jjloneman/okf-tools": minor
---

Rename the `OKF drafts` commit status to `📝 OKF drafts`, so it opens with an emoji like every other check on a pull request. A ruleset requires the status by its exact name, so rename the required check in the same change that moves `okf-check.yml`'s ref and its okf-tools, or every pull request waits on a name nothing posts. Move `okf-sign-off.yml`'s `okf-version` at the same time: until it moves, `/okf leave-draft` posts the old name, so re-run the OKF check after a leave.
