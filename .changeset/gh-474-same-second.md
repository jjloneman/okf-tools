---
"@jjloneman/okf-tools": patch
---

Stamp an edit later than a sign-off made in the same second: `okf touch` and `okf deprecate` then write `generated.at` with milliseconds, such as `2026-12-15T21:31:33.412Z`, so the record no longer reads as `human-reviewed` for text the person never saw (OKF v0.3 §5.3). A sign-off made after the edit counts at once. Every other stamp is the clock's whole second, as before.
