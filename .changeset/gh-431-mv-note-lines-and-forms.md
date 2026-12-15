---
"@jjloneman/okf-tools": patch
---

`okf mv` no longer leaves a line to the old path in the index the record leaves: a line with a note under it, a nested or numbered line, or a link in the note now names the new path, and the note stays where it was written. It also plans each file once when git lists it in another Unicode form than the disk holds, such as an untracked record stored decomposed on macOS, so nothing is written back at the old path, and where git lists names composed, a destination typed decomposed is spelled composed, so every link to the record matches what git lists.
