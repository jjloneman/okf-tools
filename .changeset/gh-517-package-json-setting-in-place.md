---
"@jjloneman/okf-tools": patch
---

Edit one setting inside `package.json`'s `okf` key in place: `okf config`, `okf init`, `okf migrate-names` and `okf verify`'s display-name question now rewrite only the setting they change, so another setting written on one line, such as a rule's options, keeps its line. An `okf` key whose first setting doesn't start a line of its own, such as one on one line, is still rewritten whole.
