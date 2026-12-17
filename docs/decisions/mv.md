---
type: Decision
title: "How okf mv moves a record and fixes the links to it"
description: "`okf mv` moves a record within its bundle and rewrites every link to it, its own links when it changes folders, and its index line, all or nothing, keeping every record's `generated` and `status`, since each edit it makes is a link repair, and `--stub` leaves a short deprecated record at the old path."
tags:
  - deprecation
  - dry-run
  - encoding
  - generated
  - git
  - links
  - markdown
  - okf-index
  - okf-mv
  - paths
sources:
  - id: exact-paths
    resource: ../../src/exact-paths.ts
    title: src/exact-paths.ts, whether the disk finds a spelling as a file
  - id: mv
    resource: ../../src/mv.ts
    title: src/mv.ts, the okf mv command
  - id: mv-apply
    resource: ../../src/mv-apply.ts
    title: src/mv-apply.ts, the move's writes, all or nothing
  - id: mv-index
    resource: ../../src/mv-index.ts
    title: src/mv-index.ts, the index sync a move plans
  - id: mv-plan
    resource: ../../src/mv-plan.ts
    title: src/mv-plan.ts, the link rewrites a move plans
  - id: mv-resolve
    resource: ../../src/mv-resolve.ts
    title: src/mv-resolve.ts, the record and path a move resolves
  - id: mv-spelling
    resource: ../../src/mv-spelling.ts
    title: src/mv-spelling.ts, the spellings a move plans
  - id: mv-stub
    resource: ../../src/mv-stub.ts
    title: src/mv-stub.ts, the stub a move leaves
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: options-mv
    resource: ../../src/options/mv.ts
    title: src/options/mv.ts, okf mv's flags and usage
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-17T06:14:26Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T01:33:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T03:41:30Z" }
  - { by: "human:jjloneman", at: "2026-12-14T03:58:44Z" }
  - { by: "human:jjloneman", at: "2026-12-14T23:21:51Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:12:56Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:09:31Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:20:07Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:40:41Z" }
  - { by: "human:jjloneman", at: "2026-12-15T01:57:56Z" }
  - { by: "human:jjloneman", at: "2026-12-15T06:52:35Z" }
  - { by: "human:jjloneman", at: "2026-12-15T16:28:35Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:45:57Z" }
  - { by: "human:jjloneman", at: "2026-12-17T06:40:08Z" }
---

# How okf mv moves a record and fixes the links to it

Renaming a record by hand breaks every relative link to it in the bundle, its line in its `index.md`, and any `superseded_by` naming it, and `okf check` then reports each broken link one by one. [#214] asked for `okf mv <from> <to>`, which moves the record and fixes all of them, and left open whether a move re-stamps.

## Decision

- **`okf mv <record> <to>`** moves one record to a new path in its own bundle, with `git mv` when git tracks it, or a plain rename when it doesn't.[^mv-resolve][^mv-apply]
  - `<to>` may be an existing folder, which keeps the file name, as `mv` does.
  - The destination is checked as `okf new` checks a new record's path: nothing may be there, not even a broken symlink, its folder must exist and not be a symlink, and it can't be `index.md`, `log.md`, or a path `okf.exclude` matches.
  - It refuses the same path, and one that differs from it only in case, which a case-insensitive disk would read as the record itself.
  - **Rejected:** moving a record into another bundle. Links between bundles leave each bundle, which OKF doesn't resolve, so the record would lose its bundle's links.
- **It rewrites every link to the record in every Markdown file in the bundles**, records, indexes and `log.md` alike: inline links and images, link reference definitions, and each frontmatter path field, such as `superseded_by` and a `sources` `resource`.[^mv-plan]
  - Each is resolved to a path in the repo, from its file's folder, or from the bundle root with a leading `/`, so a link from another bundle is followed too, and written anew in the same form, keeping a `#fragment`, angle brackets, a leading `./` and a trailing `/`, and percent-encoding a character a link can't hold, a space inside angle brackets included (§6, [#385]).
  - When the record changes folders, its own relative links and path fields are rewritten to name the same files from its new folder, including those that leave the bundle, such as a `sources` path to the code, and those that climb out of the repo ([#385]).
  - A link or path field spelling the record's path in another Unicode form, such as a decomposed `café.md`, names the record only where the disk finds that spelling as the record's own file, the same device and inode by `lstat`, as macOS does, and is rewritten to the new path like any other ([#412]).[^mv-plan][^exact-paths]
    - §6 says nothing of Unicode forms, so another form is the record only where the disk makes it one: a disk that keeps the forms apart, as Linux does, finds another file there, or none, and the link is left alone.
    - It asks more than `okf index` asks of a record line, that the disk finds the spelling at all (see [How okf index keeps an index.md in step with its records](index-sync.md)), since a move rewrites the link, and a link to another file must keep naming that file.
    - **Rejected:** matching every link by its Unicode form alone, which on Linux would point a link to a separate file at the moved record.
  - Each file is planned once, as of [#431]: a file git lists in another Unicode form than the disk's, such as an untracked record stored decomposed, which git on macOS lists composed, is folded into one spelling where the disk finds both as one file, the record into the spelling it was resolved to, so no edit is written back at the old path.[^mv][^mv-spelling]
    - Where git lists names composed (`core.precomposeUnicode`, which `git init` sets on macOS), a `<to>` typed decomposed is spelled composed, so each link to the record names it as git will list it; elsewhere it's kept as typed, since git lists it as the disk holds it ([#431]).
    - **Rejected:** respelling `<record>` too, to the form git lists, which [#431] first proposed. `okf index`'s records come from the disk's listing, in the disk's spelling, so the record would no longer match its own entry there, and the new index would never list it.
  - Links in code are masked, as `okf migrate` masks them; a URL, a bare fragment, and a `sources` `resource` holding whitespace, a scope descriptor, are left alone; any other path field is a path (§6.2), so a raw space in it is rewritten percent-encoded ([#385]).
  - As of [#404], it reads where a block starts as CommonMark does, as `okf check`'s trivial-edit reading does, so each link it rewrites keeps the record's sign-off under `T006` (see [How okf check judges whether a sign-off still holds](trust-rules.md)): a link in indented code is code, and a line that only looks like a link reference definition inside a paragraph is text, so it leaves both alone.
    - `okf check`'s `W115` reads them the same way, so it never warns about a link `okf mv` left alone, such as one in indented code or in a fence inside a list item.
  - A path field in a block scalar, or frontmatter with a YAML anchor or alias, refuses the move when it needs a rewrite, as `okf migrate` refuses them.
- **It refuses a bundle declared before OKF v0.3**, or with no version it can read, since a bare link or path field in it may name a file from the bundle root, as v0.2's examples wrote path fields, so its target can't be told from its text: `okf migrate` rewrites those first (see [How okf migrate moves a bundle to OKF v0.3](migrate.md)).[^mv-resolve]
  - **Rejected:** reading such a bundle through §12.1's root fallback, which covers path fields only, never links[^okf-spec], and which `okf migrate` already settles once for the whole bundle.
- **It syncs the index lines as `okf index` would**, with `syncIndex`, over the texts it plans, so it also rewrites any other line in those indexes that's out of date and adds any record no line lists.[^mv-index]
  - When the record's nearest `index.md` stays the same, its line is rewritten like any other link, in another Unicode form too, keeping its place and the lines indented under it ([#412]).
  - When it changes, the old index's line is left out of the rewrite, and both indexes are synced seeing the old path as gone, in each spelling the disk finds as the record, since macOS finds it by either Unicode form until the move ([#403], [#412]), so the old one drops the line and the new one adds it, rather than listing the record twice.
    - The sync drops only a top-level line with nothing indented under it, so, as of [#431], the old index is then planned again and synced once more, and each line to the old path the first sync kept is rewritten to the new path like any other link.[^mv-index]
    - That keeps a line with a note under it, which is the person's own, beside its note, as `okf index` keeps it (see [How okf index keeps an index.md in step with its records](index-sync.md)), and fixes a nested or numbered line, or a link in the note, rather than leaving each to the old path for `W115` to warn on.
    - The record is then listed in both indexes: the old one's line with its note, and the new one's. If the record is deleted later, `okf index` keeps the old index's line and its note, and `W115` warns.
    - **Rejected:** moving the line and its note into the new index, which writes the person's note into a file they didn't put it in, at a place the sync must pick.
    - **Rejected:** dropping the line and its note, which deletes what the person wrote.
  - An index it can't sync, a symlink or one listing a record that can't be read, refuses the move, as it refuses `okf index`.
  - It syncs only the indexes the bundle holds, by the rule `okf index` and `okf check` share, so an `index.md` git ignores or `okf.exclude` leaves out keeps its line to the old path ([#256]).
  - **Rejected:** leaving the index to a second `okf index` run, which leaves the index wrong between the two.
- **It re-stamps nothing**, as of [#387]: every edit it makes to a record, a body link or a path field that follows the move, is a link repair, which OKF v0.3 §5.2 says doesn't change `generated.at`[^okf-spec], so every record keeps `generated` and `status`, and a signed-off one stays signed off.[^mv]
  - `okf check`'s `T006` reads a changed link target as a trivial edit, by the same finder `okf mv` rewrites with, so it passes them (see [How okf check judges whether a sign-off still holds](trust-rules.md)); the re-stamp exceptions the shipped rules quote name a trivial edit: formatting, whitespace or link repair.
  - It takes no `--by` or `--draft`, since it changes no record's `generated` or `status`, and a stub's are okf-tools' own, below.
  - As of 2026-11-25, upstream's okf-generate keeps `generated.at` for a move too, which changes how a record is found but not what it says (see [How okf new and okf touch stamp generated](new-and-touch.md)).
  - Upstream's same rule, as of 2026-12-07, also keeps a short deprecated record at the old path, with `superseded_by` naming the new one, as OKF v0.3 §5.4's informative guidance on moving a concept says[^okf-spec]. `okf mv` leaves one when `--stub` asks, below.
  - **Rejected:** re-stamping each record whose text it changes, from the clock and `--by`, with `--draft` to set a `stable` one back to draft, as it did before [#387], when `T006` failed any body change under a sign-off. It sent every record linking to a moved one back for sign-off over a link repair, against §5.2.
  - **Rejected:** keeping `--by` and `--draft` as flags that do nothing, so an older caller's command still runs. A flag that changes nothing reads as if it did, and a usage error names the fix.
- **It lists each link to the record from outside the bundles**, from the Markdown files git would track outside them and the files `okf.exclude` leaves out, by file and line, and leaves them for the person, as [#214] scoped them out.[^mv]
  - Under `--stub`, each still works, so its line says the stub keeps it working, and names the new path to point it at when the person can.
- **`--stub` leaves a short deprecated record at the old path**, as of [#390], the owner's call, so links and stored references from outside the repo keep working, as §5.4 suggests[^okf-spec].[^mv-stub]
  - It's opt-in: a move leaves nothing at the old path without it, since most moves have nothing outside the repo linking to them, and a stub stays for good.
  - The stub is frontmatter alone: the record's `type`, or `Reference` for an `Attested Computation`, its title with ` (moved)` after it, or none when it has none, a fixed `description`, `status: deprecated`, `superseded_by` from the bundle root, and `generated`.
    - An `Attested Computation`'s stub is a `Reference`, as of 2026-12-15 ([#474]), one of §4.1's own example types[^okf-spec]. §10.2 requires a `runtime` of that type, and a stub holds no computation, so a stub with the record's type failed `okf check --strict` (`W111`, `W112`). Nothing recognizes a stub by its `type`, only by its `status`, its `superseded_by` and its empty body.
      - **Rejected:** `Reference` for every stub, which takes the type readers filter by from every other record's stub, for a problem one type has.
      - **Rejected:** copying the `runtime` and the computation into the stub, which leaves two copies of a sanctioned computation, one of them retired.
    - `superseded_by` has a meaning only with `status: deprecated` (§5.4), so a stub is never a draft, and no draft check waits on it.
    - The `description` names no path, since `okf mv` rewrites `superseded_by` when the record moves again, but never prose.
    - `generated.by` is `okf-tools/<version>`, as `okf merge-driver` stamps what it writes, since okf-tools writes every word of it.
    - It has no `verified`: `okf status` lists it as never signed off, and `okf verify --yes --changed` signs it off like any record.
    - It has no `tags`, so it doesn't come up beside the record under each one; a repo that turns on `tags-required` or `tags-count` fails it until someone adds a tag, or for `tags-count` as many as its `min`.
  - The old path's index lists it, on a line of its own: the record's line, and any note under it, follow the record.[^mv-index] The line joins the index's first list, as a record `okf new` writes does.
  - It's staged when git tracked the record, so a commit of the move holds the file its index line names.[^mv-apply]
  - It's refused, with nothing written, when git's ignore rules match the old path, even for a record git tracks: `git add` refuses such a stub, and an untracked one would leave each clone's index naming a file it doesn't have.
  - Moving the record back is refused until the stub is deleted, as any move onto a file is.
  - A signed-off record stays signed off past its stub, and an edit to it fails `T006`, since the sign-off is followed to the base record it came from (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - When another branch signed off or edited the record at its old path, `okf merge-driver` stops the merge and names the new one (see [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md)).
  - The record's history is followed past its stub too, as of [#435], so a `T007` notice that a cited file changed before the move stays, and `okf diff` still starts at the sign-off at the old path (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - **Rejected:** a stub on every move, with a `--no-stub`, which leaves a record behind for good where nothing needs one.
  - **Rejected:** documenting `okf new` and `okf deprecate --superseded-by` as the way to write one: three commands, and nothing to stage it or list it.
  - **Rejected:** a body with a heading and a link to the new path, since a title with brackets or a line break would break a hand-built one while `okf check` passes.
  - **Rejected:** the record's title unchanged, which gives an index that lists both two lines that read the same.
  - **Rejected:** a `--by` for the stub, which names someone who wrote none of it.
- **It writes all files or none, and commits nothing**: it plans every file first, moves the record, leaves any stub, then writes the files with `writeRecords`, which restores what it wrote when a write fails, and then takes the stub out and moves the record back, naming anything it couldn't restore.[^mv-apply]
  - **Rejected:** writing first and moving last, which would leave every file written when `git mv` fails, such as on a held `index.lock`.
- **`--dry-run` prints each edit as a diff**, the moved record's under its new path, then `Would move <from> to <to>.`, or, under `--stub`, the stub as a new file first, and `Would move <from> to <to>, and leave a stub at <from>.`, and writes nothing, as every command that writes does (see [How okf-tools lays out its commands](command-layout.md)).[^options-mv]

## Why

- A move is one change, so one command makes all of it: the person sees every file it touched in one diff, and no broken link is left between steps.
- Reusing `okf migrate`'s link finder and `okf index`'s sync means a link or an index line reads the same to `okf mv` as to the commands that check and write them.
- A move changes where records point, not what they say, so it keeps every sign-off, as §5.2 does for a link repair.

## Links

- [#214], which asked for `okf mv` and left the re-stamp open.
- [#63], the borrowings from other OKF tools it was split out of.
- [#256], which made it sync only the indexes the bundle holds, by the rule `okf index` follows.
- [#387], which made it keep `generated`, since a link repair is a trivial edit under OKF v0.3 §5.2.
- [How okf new and okf touch stamp generated](new-and-touch.md)
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [How okf index keeps an index.md in step with its records](index-sync.md)
- [How okf migrate moves a bundle to OKF v0.3](migrate.md)
- [How okf-tools lays out its commands](command-layout.md)
- [#385] — percent-encoding inside angle brackets, links out of the repo, and scope descriptors in `sources` only.
- [#403], which drops the old index's line when it names the record in another Unicode form.
- [#404] — indented code, and a definition-shaped line inside a paragraph, left alone, as CommonMark reads them.
- [#412], which rewrites a link spelling the record in another Unicode form where the disk finds it as the record's file.
- [#431], which rewrites an old index's line that the sync keeps, such as one with a note under it, plans each file once, and spells a `<to>` typed decomposed as git will list it.
- [#390], which added `--stub`, with the owner's picks.
- [#435], which follows a record's history past its stub.
- [#474], which gave an Attested Computation's stub a type that needs no `runtime`.
- [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md)

[^exact-paths]: `src/exact-paths.ts`, `makeSameFileProbe`, the same file by device and inode.

[^mv]: `src/mv.ts`, the command: the plan and what it prints.

[^mv-apply]: `src/mv-apply.ts`, the writes, and undoing them.

[^mv-index]: `src/mv-index.ts`, the index sync over the planned texts.

[^mv-plan]: `src/mv-plan.ts`, each file's link and path field rewrites.

[^mv-resolve]: `src/mv-resolve.ts`, the record and its new path, and the moves it refuses.

[^mv-spelling]: `src/mv-spelling.ts`, each file folded into one spelling, and whether git lists names composed.

[^mv-stub]: `src/mv-stub.ts`, the stub's text and its index line's fields.

[^options-mv]: `src/options/mv.ts`, the flags and the usage.

[^okf-spec]: OKF v0.3 §5.2: "A trivial edit (format, whitespace, link repair) does not change `generated.at`." §5.4's informative note on moving a concept: keep a short deprecated concept at the old path, with `superseded_by` set to the new one. §6.2 and §12.1: the root fallback, for path fields only, in a bundle that declares 0.2 or earlier, or no version.

[#63]: https://github.com/jjloneman/okf-tools/issues/63
[#214]: https://github.com/jjloneman/okf-tools/issues/214
[#256]: https://github.com/jjloneman/okf-tools/issues/256
[#385]: https://github.com/jjloneman/okf-tools/issues/385
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#390]: https://github.com/jjloneman/okf-tools/issues/390
[#403]: https://github.com/jjloneman/okf-tools/issues/403
[#404]: https://github.com/jjloneman/okf-tools/issues/404
[#412]: https://github.com/jjloneman/okf-tools/issues/412
[#431]: https://github.com/jjloneman/okf-tools/issues/431
[#435]: https://github.com/jjloneman/okf-tools/issues/435
[#474]: https://github.com/jjloneman/okf-tools/issues/474
