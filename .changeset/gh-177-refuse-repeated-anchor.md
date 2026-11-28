---
"@jjloneman/okf-tools": patch
---

Refuse a record whose frontmatter sets an anchor a second time before any edit, as `unsupportedLayout`, so `okf verify`, `okf touch`, `okf deprecate` and `okf check --fix` never write a record that `okf check` then fails as `E002`.
