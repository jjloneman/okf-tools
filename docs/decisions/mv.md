---
type: Decision
title: How okf mv moves a record and fixes the links to it
description: "`okf mv` moves a record within its bundle and rewrites every link to it, its own links when it changes folders, and its index line, all or nothing, re-stamping each record whose text it changes but not one it only moves."
tags:
  - dry-run
  - encoding
  - generated
  - git
  - links
  - okf-index
  - okf-mv
  - paths
sources:
  - id: mv
    resource: ../../src/mv.ts
    title: src/mv.ts, the okf mv command
  - id: mv-index
    resource: ../../src/mv-index.ts
    title: src/mv-index.ts, the index sync a move plans
  - id: mv-plan
    resource: ../../src/mv-plan.ts
    title: src/mv-plan.ts, the link rewrites a move plans
  - id: options-mv
    resource: ../../src/options/mv.ts
    title: src/options/mv.ts, okf mv's flags and usage
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-13T21:38:22Z" }
verified: { by: human:jjloneman, at: 2026-12-13T22:48:11Z }
---

# How okf mv moves a record and fixes the links to it

Renaming a record by hand breaks every relative link to it in the bundle, its line in its `index.md`, and any `superseded_by` naming it, and `okf check` then reports each broken link one by one. [#214] asked for `okf mv <from> <to>`, which moves the record and fixes all of them, and left open whether a move re-stamps.

## Decision

- **`okf mv <record> <to> --by <producer>`** moves one record to a new path in its own bundle, with `git mv` when git tracks it, or a plain rename when it doesn't.[^mv]
  - `<to>` may be an existing folder, which keeps the file name, as `mv` does.
  - The destination is checked as `okf new` checks a new record's path: nothing may be there, not even a broken symlink, its folder must exist and not be a symlink, and it can't be `index.md`, `log.md`, or a path `okf.exclude` matches.
  - It refuses the same path, and one that differs from it only in case, which a case-insensitive disk would read as the record itself.
  - **Rejected:** moving a record into another bundle. Links between bundles leave each bundle, which OKF doesn't resolve, so the record would lose its bundle's links.
- **It rewrites every link to the record in every Markdown file in the bundles**, records, indexes and `log.md` alike: inline links and images, link reference definitions, and each frontmatter path field, such as `superseded_by` and a `sources` `resource`.[^mv-plan]
  - Each is resolved to a path in the repo, from its file's folder, or from the bundle root with a leading `/`, so a link from another bundle is followed too, and written anew in the same form, keeping a `#fragment`, angle brackets, a leading `./` and a trailing `/`, and percent-encoding a character a link can't hold, a space inside angle brackets included (§6, [#385]).
  - When the record changes folders, its own relative links and path fields are rewritten to name the same files from its new folder, including those that leave the bundle, such as a `sources` path to the code, and those that climb out of the repo ([#385]).
  - Links in code are masked, as `okf migrate` masks them; a URL, a bare fragment, and a `sources` `resource` holding whitespace, a scope descriptor, are left alone; any other path field is a path (§6.2), so a raw space in it is rewritten percent-encoded ([#385]).
  - A path field in a block scalar, or frontmatter with a YAML anchor or alias, refuses the move when it needs a rewrite, as `okf migrate` refuses them.
- **It refuses a bundle declared before OKF v0.3**, or with no version it can read, since v0.2 read a bare link from the bundle root too, so a link's target can't be told from its text: `okf migrate` rewrites those links first (see [How okf migrate moves a bundle to OKF v0.3](migrate.md)).[^mv]
  - **Rejected:** reading such a bundle's links through v0.2's fallback, which `okf migrate` already settles once for the whole bundle.
- **It syncs the index lines as `okf index` would**, with `syncIndex`, over the texts it plans, so it also rewrites any other line in those indexes that's out of date and adds any record no line lists.[^mv-index]
  - When the record's nearest `index.md` stays the same, its line is rewritten like any other link, keeping its place.
  - When it changes, the old index's line is left out of the rewrite, and both indexes are synced seeing the old path as gone, so the old one drops the line and the new one adds it, rather than listing the record twice.
  - An index it can't sync, a symlink or one listing a record that can't be read, refuses the move, as it refuses `okf index`.
  - It syncs only the indexes the bundle holds, by the rule `okf index` and `okf check` share, so an `index.md` git ignores or `okf.exclude` leaves out keeps its line to the old path ([#256]).
  - **Rejected:** leaving the index to a second `okf index` run, which leaves the index wrong between the two.
- **It re-stamps each record whose text it changes**, the moved record included, with `okf touch`'s edit, from the clock and `--by`; `--draft` sets a `stable` one back to `draft`, as `okf touch --draft` does. A record it only moves, whose text doesn't change, keeps `generated` and `status`.[^mv]
  - As of 2026-11-25, upstream's okf-generate keeps `generated.at` for a move, which changes how a record is found but not what it says (see [How okf new and okf touch stamp generated](new-and-touch.md)), so a rename alone stays signed off.
  - Upstream's same rule, as of 2026-12-07, also keeps a short deprecated record at the old path, with `superseded_by` naming the new one. `okf mv` leaves nothing at the old path, since it lists the links from outside the bundles instead, as [#214] scoped them; `okf new` and `okf deprecate` can write such a record.
  - A rewritten body link changes the text under a sign-off, which `okf check`'s `T006` gate fails unless the record is re-stamped (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - **Rejected:** re-stamping nothing, as upstream does for the move itself. Every record whose body links to a moved record would then fail `T006` under its sign-off.
  - **Rejected:** re-stamping only body edits, keeping `generated` for a path field that follows the move. The exception for a `sources` path that follows its file's rename covers a cited file that moved; `superseded_by`, and a record's own `sources` after it moves, would need new phrases in the re-stamp exceptions every shipped copy of the rules quotes, for a narrow saving.
- **It lists each link to the record from outside the bundles**, from the Markdown files git would track outside them and the files `okf.exclude` leaves out, by file and line, and leaves them for the person, as [#214] scoped them out.[^mv]
- **It writes all files or none, and commits nothing**: it plans every file first, moves the record, then writes them with `writeRecords`, which restores what it wrote when a write fails, and then moves the record back, naming anything it couldn't restore.[^mv]
  - **Rejected:** writing first and moving last, which would leave every file written when `git mv` fails, such as on a held `index.lock`.
- **`--dry-run` prints each edit as a diff**, the moved record's under its new path, then `Would move <from> to <to>.`, and writes nothing, as every command that writes does (see [How okf-tools lays out its commands](command-layout.md)).[^options-mv]

## Why

- A move is one change, so one command makes all of it: the person sees every file it touched in one diff, and no broken link is left between steps.
- Reusing `okf migrate`'s link finder and `okf index`'s sync means a link or an index line reads the same to `okf mv` as to the commands that check and write them.
- Re-stamping by whether the text changed needs no new rule: a record's sign-off stays exactly as long as its text does, and the shipped re-stamp exceptions stay as they are.

## Links

- [#214], which asked for `okf mv` and left the re-stamp open.
- [#63], the borrowings from other OKF tools it was split out of.
- [#256], which made it sync only the indexes the bundle holds, by the rule `okf index` follows.
- [How okf new and okf touch stamp generated](new-and-touch.md)
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [How okf index keeps an index.md in step with its records](index-sync.md)
- [How okf migrate moves a bundle to OKF v0.3](migrate.md)
- [How okf-tools lays out its commands](command-layout.md)
- [#385] — percent-encoding inside angle brackets, links out of the repo, and scope descriptors in `sources` only.

[^mv]: `src/mv.ts`, the command: resolving the move, the plan, the re-stamps, and the writes.

[^mv-index]: `src/mv-index.ts`, the index sync over the planned texts.

[^mv-plan]: `src/mv-plan.ts`, each file's link and path field rewrites.

[^options-mv]: `src/options/mv.ts`, the flags and the usage.

[#63]: https://github.com/jjloneman/okf-tools/issues/63
[#214]: https://github.com/jjloneman/okf-tools/issues/214
[#256]: https://github.com/jjloneman/okf-tools/issues/256
[#385]: https://github.com/jjloneman/okf-tools/issues/385
