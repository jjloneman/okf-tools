---
"@jjloneman/okf-tools": patch
---

`okf init` turns the merge driver on: it writes `merge=okf` lines for each bundle's records between `# okf:start` and `# okf:end` in `.gitattributes`, and sets `merge.okf.name` and `merge.okf.driver` in the clone it's run in. `--git-config-only` sets only the git config, and `--no-git-config` skips it; `okf init --check` now fails while either is missing or out of date, so a check in CI passes `--no-git-config`.
