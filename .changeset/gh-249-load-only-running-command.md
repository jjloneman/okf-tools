---
"@jjloneman/okf-tools": patch
---

`okf` and `okf-verify` now load only the code of the command that runs, so a quick command such as `okf --version`, or `okf merge-driver`, which git runs once per conflicted record, no longer loads every other command first. A command whose code fails to load, such as after a broken install, prints `Couldn't run the command:` and why, and exits `1`.
