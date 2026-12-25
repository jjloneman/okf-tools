---
"@jjloneman/okf-tools": patch
---

When `okf merge-driver` keeps a sign-off because both sides hold the same text, it now takes `status` from the side that signed the record off. Before, merging a signed-off record into a branch that still had it as a draft left it `status: draft`, and `okf check` warned `T002`. A sign-off that isn't current never brings its side's `stable` over your side's `draft`.
