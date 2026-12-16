---
"@jjloneman/okf-tools": patch
---

Add `okf dashboard`, which keeps one GitHub issue listing every record on the default branch that needs verifying: never verified, changed since, or citing a file that changed since. The reusable `okf-dashboard.yml` workflow runs it on each push, with `contents: read` and `issues: write` and no secret, and `okf init --dashboard` writes its caller. The issue closes once nothing needs verifying and opens again when something does, and `okf dashboard --dry-run` prints its text without writing anything.
