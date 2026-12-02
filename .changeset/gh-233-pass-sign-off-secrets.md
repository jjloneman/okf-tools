---
"@jjloneman/okf-tools": patch
---

The reusable `okf-sign-off.yml` workflow now requires its caller to pass `OKF_SIGN_OFF_CLIENT_ID` and `OKF_SIGN_OFF_PRIVATE_KEY` by name, since GitHub gives a called workflow only the secrets its caller passes, environment secrets too; add the `secrets` block from the README's "Signing off from GitHub" to your caller.
