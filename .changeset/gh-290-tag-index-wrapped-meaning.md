---
"@jjloneman/okf-tools": patch
---

`okf index` reads a tag-index line that a formatter wrapped with the lines it wraps onto, so the whole meaning is kept, and keeps a current wrapped line as written, so `okf index --check` passes on a formatted index.
