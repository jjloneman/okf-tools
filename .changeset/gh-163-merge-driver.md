---
"@jjloneman/okf-tools": patch
---

Add `okf merge-driver`, a git merge driver that merges a record whose only conflict is its sign-off stamps, as when two branches each signed it off, and re-stamps it from the clock so it shows as changed until it's signed off again; any other conflict keeps git's markers. Enable it with a `merge=okf` line in `.gitattributes` and the `git config` lines `okf merge-driver --help` prints.
