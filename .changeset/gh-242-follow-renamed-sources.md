---
"@jjloneman/okf-tools": patch
---

`okf check` now follows a cited file that git renamed with no change since the record was last re-stamped or signed off: `T008` names the new path, and `okf format` cites it there while keeping `generated` and `status`, so the record stays signed off. A rename with any change still counts as a change, and the record rules, the tag rules and the okf-record skill list the new exception.
