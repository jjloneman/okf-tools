---
"@jjloneman/okf-tools": patch
---

`T007` no longer notes a JavaScript or TypeScript file whose comments were only wrapped onto more lines, so a formatter that wraps long comments doesn't send records back for sign-off; a changed word, a wrapped directive such as `@ts-ignore`, and a line break that can change what the code does still count
