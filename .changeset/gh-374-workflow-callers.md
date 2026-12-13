---
"@jjloneman/okf-tools": patch
---

`okf init --workflows` writes `.github/workflows/okf-check-caller.yml`, a caller of `okf-check.yml`, and `okf init --sign-off-environment <name>` also writes `okf-sign-off-caller.yml`, a caller of `okf-sign-off.yml` with the environment that holds the app's secrets. Both are pinned to the commit this release was built from, and every later `okf init` refreshes them, keeping the names, the check caller's triggers and the `with:` inputs, and dropping, by name, an input the release doesn't declare. `okf init --check` fails a caller that's missing, pinned to another release, grants less than the release's jobs need, or is otherwise out of date, so after upgrading, run `okf init` in the same pull request to move the pins.
