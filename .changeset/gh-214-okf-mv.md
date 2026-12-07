---
"@jjloneman/okf-tools": patch
---

Move a record and fix the links to it with `okf mv <record> <to> --by <producer>`: it moves the record within its bundle, with `git mv` when git tracks it, rewrites every link to it in the bundles, its own links when it changes folders, and its index line, re-stamps each record whose text it changes, and lists the links to it from outside the bundles; `--draft` sets a `stable` record it rewrites back to draft, and `--dry-run` prints the edits and writes nothing
