---
type: Decision
title: "How okf index keeps an index.md in step with its records"
description: "`okf index` rewrites each top-level list line that links to a record from its title and description, sorted by title within its run, adds missing records, drops gone ones, and keeps a tag index between markers; everything else in the file stays as written, and `--check` fails when an index differs."
tags:
  - case-sensitivity
  - encoding
  - exit-codes
  - index
  - links
  - okf-index
  - okf-tags
  - paths
  - refusals
  - safety
  - tags
sources:
  - id: cli-index-command
    resource: ../../src/cli/index-command.ts
    title: src/cli/index-command.ts, okf index's runner
  - id: cli-tags
    resource: ../../src/cli/tags.ts
    title: src/cli/tags.ts, okf tags' runner
  - id: index-command
    resource: ../../src/index-command.ts
    title: src/index-command.ts, the okf index command
  - id: index-item
    resource: ../../src/index-item.ts
    title: src/index-item.ts, reading one record line and its wrap
  - id: index-links
    resource: ../../src/index-links.ts
    title: src/index-links.ts, where a record line's link points
  - id: index-nearest
    resource: ../../src/index-nearest.ts
    title: src/index-nearest.ts, the one rule for which index lists a path
  - id: index-read
    resource: ../../src/index-read.ts
    title: src/index-read.ts, reading an index's body into lines and runs
  - id: index-sync
    resource: ../../src/index-sync.ts
    title: src/index-sync.ts, the rewrite of one index.md
  - id: index-write
    resource: ../../src/index-write.ts
    title: src/index-write.ts, writing an index's runs and tag index back
  - id: options-index-command
    resource: ../../src/options/index-command.ts
    title: src/options/index-command.ts, okf index's flags and usage
  - id: options-tags
    resource: ../../src/options/tags.ts
    title: src/options/tags.ts, okf tags' flags and usage
  - id: tags
    resource: ../../src/tags.ts
    title: src/tags.ts, the okf tags command
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-14T02:51:24Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T22:48:11Z" }
  - { by: "human:jjloneman", at: "2026-12-15T03:06:15Z" }
---

# How okf index keeps an index.md in step with its records

A bundle's `index.md` repeats each record's title and description on one line, so the two drift apart, and listing a bundle's tags meant a `grep '^tags:'` that misses a block list. `okf index` rewrites those lines from frontmatter, and `okf tags` lists the tags.

## Decision

As of 2026-12-10, from `src/index-sync.ts`[^index-sync] (since [#219], with `src/index-read.ts`[^index-read] and `src/index-write.ts`[^index-write]), `src/index-command.ts`[^index-command], `src/tags.ts`[^tags], `src/options.ts` (since [#200], `src/options/index-command.ts`[^options-index-command] and `src/options/tags.ts`[^options-tags]), and `src/cli.ts` (since [#222], `src/cli/index-command.ts`[^cli-index-command] and `src/cli/tags.ts`[^cli-tags]):

- **Only record lines are rewritten:** a top-level list item that opens with a link to a record. Its link text becomes the `title`, escaped, or the file name with none; what follows becomes the `description` on one line, after the separator the line already uses.
  - **A wrapped line is read whole** ([#270]), by `src/index-item.ts`[^index-item]: the lines a formatter such as Prettier wraps it onto, indented under it before any line that ends a paragraph in Markdown (a list item, a heading, a block quote, an HTML comment or fenced code), join it with single spaces, and the separator is read from the joined text, since Prettier can wrap right after it.
    - Prettier wraps before any other `<`, such as inline HTML or an autolink, and before a `|`, so a line opening with one is a wrap; ending the wrap there would leave its text behind on every rewrite.
    - A line is current when, joined with its wrap, it's what `okf index` would write; a current one is kept as written, so `okf index --check` and `index-entry-stale` agree on a wrapped index.
    - A stale one is rewritten on one line, its wrap dropped, leaving the wrapping to the formatter, so the wrap an older `okf index` left under a line it rewrote goes too.
    - A line of the person's own indented under a record line, with no blank line or list marker before it, is part of the item's paragraph in Markdown, so it's read as the wrap: it makes the line stale, and goes when the line is rewritten, as it does with a gone record's line, unless something else is indented under that.
    - **Rejected:** counting a line current when its first line alone matches, to keep such a note; that also kept the leftover wrap the issue reports, with no finding.
    - **Rejected:** writing the line wrapped at the formatter's width, which would mean reading `proseWrap` and print width from each repo's Prettier config; the formatter already rewraps a long line.
    - **Rejected:** reading only the first line, as before [#270], which flagged every wrapped line as stale and left its wrap behind when rewriting it.
    - An unindented (lazy) wrap and a tab under an item indented one space aren't read whole; Prettier writes neither.
  - The target, anything else indented under the line, the frontmatter (such as a root index's `okf_version`), headings, prose, fenced code, and every other line are kept as written.
  - **Rejected:** regenerating the whole index, which would overwrite an index's own prose and headings, out of scope by the issue.
- **Each run of consecutive record lines is sorted by title, ignoring case, then path**, so a grouped index keeps each record under the heading it's already in.
  - Two lines linking the same record rank level, so they stay in the order written, each with its own indented lines ([#243]).
- **A record no line lists joins the first run**, or a new list under the first heading, or at the end with none; the index that lists it is the nearest `index.md` the bundle holds in its folder or above, inside the bundle, by `src/index-nearest.ts`[^index-nearest] ([#256]).
  - The bundle holds an `index.md` as `okf check` reads the bundle: git would track it, and neither a dot-folder below the bundle nor `okf.exclude` leaves it out, and it's on disk, not a symlink out of the bundle. A record in a dot-folder, or one `okf.exclude` leaves out, has no index.
  - `okf index`, `okf new`, `okf mv`, `okf check`'s index rules and `--fix`, and `okf hook` all ask this one rule, so the index a command writes is the one the rules judge, and `okf format` clears what `okf check` reports.
  - **Rejected:** each command finding the nearest index its own way, as four copies did before [#256]: `okf index` counted an ignored or excluded index the rules never read, so it wrote one index while the rules asked for another, and nothing could clear the finding.
  - **Rejected:** counting every `index.md` on disk, as `okf index` did; an index git ignores or `okf.exclude` leaves out isn't part of the bundle `okf check` judges.
  - A line linking to any record is rewritten wherever it is, so a record listed in two indexes stays in both.
  - A record any list line already links to, nested or numbered, isn't added again; a line spelling its path in another case names another file, since paths are case-sensitive on every OS (§6), so the record gets its own line ([#385]).
    - A record line spelling its path in another Unicode form, such as a decomposed `café.md`, names the record only where the disk finds that spelling, as macOS does, by `src/index-item.ts`[^index-item]; §6 says nothing of Unicode forms, so another form is the same file only where the disk makes it one ([#403]).
    - Its target is rewritten in the record's own spelling, each name in it taking the record's, so a leading `/` or `./` and a `#fragment` stay; the index then reads the same on a disk that keeps the forms apart, as Linux does, where the line names no file and is dropped as gone.
    - A nested or numbered line, which is never rewritten, lists the record only as spelled, so the record gets its own line on every disk.
- **A target is written as §6 says** ([#385]): relative to the index, and percent-encoded, such as `my%20record.md`, where a space was once written in `<…>`.
  - A record line's target in `<…>` is read as stale and rewritten bare, so `okf index --check` and the index rules report such a line once.
  - A target with a leading `/` resolves from the index's bundle root, so its line is synced like any other.
- **Every `index.md` the bundles hold is synced**, so an index whose records were all removed still loses their lines.
- **A line linking to a gone Markdown file**, its target resolved by `src/index-links.ts`[^index-links], **that this index would list is dropped**, by `src/index-nearest.ts`[^index-nearest], since its record was removed: one in the index's folder, or in a folder below with no held `index.md` between, the same nearest-index rule that adds a record ([#247], [#256]).
  - A link outside that folder, or below a folder with an `index.md` of its own, is kept, since another index lists it; so is a link into a dot-folder or a path `okf.exclude` leaves out, since the bundle holds no file there for any index to list; and so is a link to anything but Markdown, and a gone line with lines indented under it, which are the person's own.
  - So a record listed in both a parent index and a nearer one, once removed, loses only the nearer one's line; the parent's is kept, since `okf index` can't tell it from a line the person wrote.
  - Markdown here means a name ending in `.md` exactly, as a record's does, so a gone `old.MD` is kept, and so is a gone `index.md` or `log.md`, which is never a record.
  - **Rejected:** dropping a gone line only in the index's own folder, as this record first read; a bundle with one root index over records in subfolders would then keep every removed record's line.
  - **Rejected:** dropping a gone line anywhere below, as the code did before [#247]; that dropped a line a deeper `index.md` lists, which may be the person's own, such as a link to a moved file.
- **It edits only `index.md` files that exist.** An index listing a record it can't read is refused, since its line can't be written, and so is a symlinked one, as records are.
- **`--check` writes nothing and exits `1` when an index is out of date**; a sync that writes exits `0`, and any refusal exits `1`.
- **The tag index sits between `<!-- tag-index:start -->` and `<!-- tag-index:end -->`**, the markers safe-fns' own script used, so its index needs no edit to switch.
  - Each tag, sorted, then a link to each of the index's records that carries it, sorted by title.
  - A tag's meaning is kept from the line already there; a tag no record carries stays, with a placeholder line, so the vocabulary never loses one unseen.
  - **A wrapped tag line is read whole** ([#290]), as a record line is: `src/index-write.ts`[^index-write] joins it with the lines it wraps onto, by `src/index-item.ts`[^index-item]'s rule, before reading the tag and its meaning, since Prettier wraps a long one mid-meaning, right after the dash, or right before it.
    - A tag line that, joined, reads as `okf index` would write it is kept as written, so `okf index --check` passes on a formatted index; any other is written on one line, its wrap dropped, for the formatter to wrap again, as a stale record line is.
    - A tag line that reads as one only alone, such as a tag with no meaning above a note indented under it, is read alone, so the tag stays in the vocabulary, as it did before [#290].
    - A meaning Prettier wraps right before an HTML comment ends there, as a record line's description does, since an HTML comment opening a line ends a paragraph in Markdown.
  - **Rejected:** records sorted by file name, as safe-fns' script did, which would order the tag index differently from the list above it.
  - Malformed markers refuse the index, as `okf init` refuses its own; markers quoted in fenced code don't count.
- **`okf tags` prints every tag with its record count, sorted by name**, read from frontmatter, so every list layout counts. `--format json` prints `TagsReport`, a public shape with `schemaVersion`.
  - **Rejected:** a `--json` flag, as the issue first said; `okf status` already takes `--format json`, and one flag for both keeps the commands alike.
- **Neither command needs a signer**, so neither asks for `okf.verifiedBy` or `--by`.

## Why

- Rewriting lines in place keeps the index the owner wrote, and fixes only what frontmatter already says.
- A check that fails in CI catches the drift the issue was filed for, the way `okf init --check` does for the agent block.
- Reading tags from frontmatter is what [How a record's tags are laid out](tags-layout.md) asked for, since a block list hides from `grep`.

## Links

- [#53]
- [#65], which asked for `okf tags`
- [#200], which split `src/options.ts` by command
- [#219], which split `src/index-sync.ts` into reading and writing an index
- [#222], which split `src/cli.ts` by command
- [#243], which made two lines linking the same record keep their order
- [#247], which dropped a gone line only where this index would list its record
- [#256], which made every command find a path's index by one rule, over the indexes the bundle holds
- [#270], which read a wrapped record line with the lines it wraps onto
- [#290], which read a wrapped tag line in the tag index the same way
- [How a record's tags are laid out](tags-layout.md)
- [What `okf init` writes, and how it keeps the agent block current](init.md)
- [#385] — targets percent-encoded and read from the bundle root, and paths case-sensitive.
- [#403] — a line naming a record in another Unicode form lists it where the disk finds that spelling, rewritten in the record's own.

[^index-sync]: `src/index-sync.ts`, the rewrite of one `index.md`.

[^index-nearest]: `src/index-nearest.ts`, the nearest held `index.md` to a path, up to the bundle that owns it.

[^index-read]: `src/index-read.ts`, an index's body read into lines and runs of record lines.

[^index-item]: `src/index-item.ts`, one record line, the lines it wraps onto, and the lines indented under it.

[^index-links]: `src/index-links.ts`, the file a record line's link names.

[^index-write]: `src/index-write.ts`, each run sorted and rewritten, missing records added, and the tag index.

[^index-command]: `src/index-command.ts`, the `okf index` command.

[^tags]: `src/tags.ts`, the `okf tags` command.

[^options-index-command]: `src/options/index-command.ts`, okf index's flags and usage.

[^options-tags]: `src/options/tags.ts`, okf tags' flags and usage.

[^cli-index-command]: `src/cli/index-command.ts`, okf index's runner.

[^cli-tags]: `src/cli/tags.ts`, okf tags' runner.

[#53]: https://github.com/jjloneman/okf-tools/issues/53
[#65]: https://github.com/jjloneman/okf-tools/issues/65
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#219]: https://github.com/jjloneman/okf-tools/issues/219
[#222]: https://github.com/jjloneman/okf-tools/issues/222
[#243]: https://github.com/jjloneman/okf-tools/issues/243
[#247]: https://github.com/jjloneman/okf-tools/issues/247
[#256]: https://github.com/jjloneman/okf-tools/issues/256
[#270]: https://github.com/jjloneman/okf-tools/issues/270
[#290]: https://github.com/jjloneman/okf-tools/issues/290
[#385]: https://github.com/jjloneman/okf-tools/issues/385
[#403]: https://github.com/jjloneman/okf-tools/issues/403
