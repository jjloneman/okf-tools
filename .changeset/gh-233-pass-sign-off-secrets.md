---
"@jjloneman/okf-tools": minor
---

The reusable `okf-sign-off.yml` workflow now declares `OKF_SIGN_OFF_CLIENT_ID` and `OKF_SIGN_OFF_PRIVATE_KEY` as required secrets, so its caller must pass both by name: add the `secrets` block from the README's "Signing off from GitHub" when you pin this release.
