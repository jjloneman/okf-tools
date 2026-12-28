---
"@jjloneman/okf-tools": patch
---

`okf init --list` now reports the `$schema` of `okf.config.json`, as a part of its own named `config-schema`. When it names an earlier release than the one running, the part is `outdated` and gives `okf init` as the next step, judged as `okf init --check` judges it. Before, `--check` failed and `--list` showed no gap. With no `okf.config.json`, no `$schema`, or one you chose, the part is `not-applicable`, since `okf init` leaves those alone. The JSON report's shape and its `schemaVersion` don't change.
