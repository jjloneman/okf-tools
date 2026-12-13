---
"@jjloneman/okf-tools": patch
---

A null or empty `title`, such as `title: ~`, `title: null` or `title: ""`, now reads as no title, as the OKF spec says (§11.2), so `okf index` lists the record by its file name, the verify commit message names it by its file name, the verify picker shows it as `(untitled)`, and `okf status --format json` reports its `title` as `null`. A title quoted as `"null"` is still the text `null`. An index that lists such a record by `~` or `null` is out of date until `okf index` runs again.
