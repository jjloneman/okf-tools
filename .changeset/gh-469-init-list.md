---
"@jjloneman/okf-tools": patch
---

Add `okf init --list`, which lists every part okf-tools offers, whether the repo uses it, and the next step for each one it lacks. It writes nothing and exits `0` whatever it finds, and `--format json` prints it for a program. `npx --yes -p @jjloneman/okf-tools@latest okf init --list` runs it in a repo without okf-tools. A plain `okf init` now ends by saying how many optional parts are off.
