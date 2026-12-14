---
"@jjloneman/okf-tools": minor
---

`okf check` now runs every rule upstream's `validate.py` runs, but `I203`, with its code, severity and wording, so a bundle that passes `okf check --strict` may now warn. New warnings: a `sources` entry with no `resource` (`W106`), a `sources[].id` given twice (`W107`), a `usage_count` with no `usage_window` (`W109`), and, in an Attested Computation, no `runtime` (`W111`), no computation, or both a `computation` field and a fenced block (`W112`), a `parameters` entry without `name` and `type` (`W113`), an `executor` or `attester` that isn't a mapping with a `resource` (`W114`), and more than one fenced block in the `Computation` section (`W126`); `I205` notes one with no `attester`. `W101` now checks `sources[].last_modified` and `usage_window`, `W103` checks `sources[].author`, and `W116` and `W119` check every path field, not only `superseded_by`. A footnote that cites a `sources` entry with no `resource` is now a `W108`.
