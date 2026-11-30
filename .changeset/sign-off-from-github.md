---
"@jjloneman/okf-tools": patch
---

Sign a pull request's draft records off from GitHub, without a terminal: the reusable `okf-sign-off.yml` workflow runs the new `okf sign-off` from a run on the Actions tab, for someone `okf.signers` names on the default branch, and pushes the commit with a GitHub App's token.
