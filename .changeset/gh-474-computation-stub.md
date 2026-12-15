---
"@jjloneman/okf-tools": patch
---

Give the stub `okf mv --stub` leaves for an `Attested Computation` the type `Reference`, since OKF v0.3 §10.2 requires a `runtime` of an `Attested Computation`, so the bundle still passes `okf check --strict`. Other stubs keep the record's type. A stub an earlier release wrote still fails with `W111` and `W112`: set its `type` to `Reference` by hand.
