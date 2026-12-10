---
"@jjloneman/okf-tools": patch
---

`okf check` no longer warns `T007` when a cited JavaScript or TypeScript module changed only in its layout, such as indentation, spaces or blank lines, so a formatter's change keeps the records citing it signed off; a line break added or removed between two tokens, and whitespace in a string, a template literal or a regex, still count. Merging `import type { A }` into `import { type A, b }` from the same module no longer counts either, and the same rules let `T008` follow a module moved and reformatted.
