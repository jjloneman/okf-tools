---
"@jjloneman/okf-tools": patch
---

A long run of blanks in a record or a cited source file no longer slows `okf touch`, `okf verify`, `okf verify --revoke`, `okf format` and `okf check`: four end-anchored regexes that backtracked in quadratic time are now linear scans. With 50,000 blanks, each regex took 3 to 4 seconds, and a whole command 4 to 9 seconds: blank lines between two frontmatter keys, blank lines inside a body, blanks inside an inline `verified` list, or spaces inside a cited file's import.
