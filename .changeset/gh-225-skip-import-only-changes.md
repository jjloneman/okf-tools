---
"@jjloneman/okf-tools": patch
---

`okf check` no longer warns with `T007` when a cited JavaScript or TypeScript file changed only in where its named imports come from since the record was last re-stamped or signed off, so moving code to a new module doesn't send every record citing a caller back to draft.
