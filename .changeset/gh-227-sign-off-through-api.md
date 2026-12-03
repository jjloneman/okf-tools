---
"@jjloneman/okf-tools": minor
---

`okf sign-off` reads the records through GitHub's contents API, signs them off in memory with `okf verify`'s refusals, and commits them in one commit through `createCommitOnBranch`, only over the head it read, with no checkout. `okf-sign-off.yml` no longer checks the pull request out, sets a git identity or pushes, so pin the workflow's commit and `okf-version` to the same release: an older `okf sign-off` needs the checkout, and this one doesn't write the outputs an older workflow pushes with.
