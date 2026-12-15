---
"@jjloneman/okf-tools": patch
---

`okf migrate` now says a v0.1 `timestamp` or `# Citations` list is lost once the bundle declares 0.3, since OKF v0.3 §12.1 lets a reader fall back to either only in a bundle that declares 0.2 or earlier, or no version; it no longer says v0.3 reads neither at all. The `okf-record` skill now says only `okf verify` signs a record off, rather than that okf-tools never does, so `okf init --check` reports an installed copy as out of date until `okf init` refreshes it.
