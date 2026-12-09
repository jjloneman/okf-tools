---
"@jjloneman/okf-tools": patch
---

`okf index`, `okf new`, `okf mv`, `okf check`'s index rules, `okf check --fix`, `okf format` and `okf hook` now find a record's index by one rule: the nearest `index.md` the bundle holds, one git would track that neither a dot-folder nor `okf.exclude` leaves out, up to the bundle that owns the record. `okf format` now clears every `index-entry-missing` finding it reports, where it used to write an `index.md` git ignores or `okf.exclude` leaves out, which `okf check` never reads. A record in a dot-folder, or one `okf.exclude` leaves out, has no index, so `okf index` no longer lists it or drops its line when it's gone; an index git ignores, one `okf.exclude` leaves out, and one symlinked out of its bundle are no longer synced.
