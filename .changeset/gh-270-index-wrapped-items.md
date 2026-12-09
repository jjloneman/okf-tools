---
"@jjloneman/okf-tools": patch
---

Read an `index.md` record line a formatter wrapped, such as Prettier with `proseWrap: "always"`, with the lines it wraps onto: `okf index` keeps a current wrapped line as written and rewrites a stale one on one line with no leftover wrap, and `index-entry-stale` no longer flags a wrapped line that matches its record
