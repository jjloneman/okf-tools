---
"@jjloneman/okf-tools": patch
---

A `/okf verify` or `/okf leave-draft` reply in a draft's review thread now signs off or leaves that thread's record, with the new `thread-replies` input on `okf-sign-off.yml`, off by default, and a relay workflow the caller adds (see the README's "Signing off from GitHub"). `okf-check.yml`'s new `thread-replies` input, also off by default, has each review comment say to reply in its thread.
