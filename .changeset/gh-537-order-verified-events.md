---
"@jjloneman/okf-tools": patch
---

When both sides of a merge signed off the same record, `okf merge-driver` now puts each sign-off the other side added where its time falls in `verified`, rather than after all of yours. Sign-offs already in the list keep their order, and which one counts doesn't change, since that goes by `at`.
