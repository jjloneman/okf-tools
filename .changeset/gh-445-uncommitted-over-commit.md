---
"@jjloneman/okf-tools": patch
---

`okf verify` signs off again a signed-off record whose cited file changed in a commit and then has uncommitted changes, staged or not, which used to hide the commit. Under `--changed`, uncommitted changes count as the branch changing the file, as they do for `okf check --changed`. `okf status` no longer lists a record as `renew` when its cited file was only reformatted, renamed or split in a commit, as `T007` allows, and then edited without committing.
