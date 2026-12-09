---
"@jjloneman/okf-tools": patch
---

`okf check` now follows a cited JavaScript or TypeScript module that was moved, such as to another folder, with no change but where its imports come from: `T008` names the new path, `okf format` cites it there, keeping `generated` and `status`, and `T007` doesn't warn about it.
