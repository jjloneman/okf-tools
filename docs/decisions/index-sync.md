---
type: Decision
title: How okf index keeps an index.md in step with its records
description: "`okf index` rewrites each top-level list line that links to a record from its title and description, sorted by title within its run, adds missing records, drops gone ones, and keeps a tag index between markers; everything else in the file stays as written, and `--check` fails when an index differs."
tags:
  - exit-codes
  - index
  - links
  - okf-index
  - okf-tags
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
  - id: index-links
    resource: ../../src/index-links.ts
    title: src/index-links.ts, where a record line's link points, and whose it is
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
status: draft
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-09T05:59:36Z }
verified: { by: human:jjloneman, at: 2026-12-07T00:53:40Z }
x-okf-restamp-reason: a cited source's markdown helpers moved to src/markdown.ts with no change in behavior (#244); then a cited source reads an index's lines once, in linear time (#248); then cited sources write the tag index from src/index-write.ts, with no change in behavior (#250)
---

# How okf index keeps an index.md in step with its records

A bundle's `index.md` repeats each record's title and description on one line, so the two drift apart, and listing a bundle's tags meant a `grep '^tags:'` that misses a block list. `okf index` rewrites those lines from frontmatter, and `okf tags` lists the tags.

## Decision

As of 2026-12-03, from `src/index-sync.ts`[^index-sync] (since [#219], with `src/index-read.ts`[^index-read] and `src/index-write.ts`[^index-write]), `src/index-command.ts`[^index-command], `src/tags.ts`[^tags], `src/options.ts` (since [#200], `src/options/index-command.ts`[^options-index-command] and `src/options/tags.ts`[^options-tags]), and `src/cli.ts` (since [#222], `src/cli/index-command.ts`[^cli-index-command] and `src/cli/tags.ts`[^cli-tags]):

- **Only record lines are rewritten:** a top-level list item that opens with a link to a record. Its link text becomes the `title`, escaped, or the file name with none; what follows becomes the `description` on one line, after the separator the line already uses.
  - The target, anything indented under the line, the frontmatter (such as a root index's `okf_version`), headings, prose, fenced code, and every other line are kept as written.
  - **Rejected:** regenerating the whole index, which would overwrite an index's own prose and headings, out of scope by the issue.
- **Each run of consecutive record lines is sorted by title, ignoring case, then path**, so a grouped index keeps each record under the heading it's already in.
  - Two lines linking the same record rank level, so they stay in the order written, each with its own indented lines ([#243]).
- **A record no line lists joins the first run**, or a new list under the first heading, or at the end with none; the index that lists it is the nearest `index.md` in its folder or above, inside the bundle.
  - A line linking to any record is rewritten wherever it is, so a record listed in two indexes stays in both.
  - A record any list line already links to, nested, numbered, or spelled in another case, isn't added again.
- **Every `index.md` in a bundle that exists is synced:** each bundle's own, each one a record lists under, and each one git tracks, so an index whose records were all removed still loses their lines.
- **A line linking to a gone Markdown file that this index would list is dropped**, by `src/index-links.ts`[^index-links], since its record was removed: one in the index's folder, or in a folder below with no `index.md` between, the same nearest-index rule that adds a record ([#247]).
  - A link outside that folder, or below a folder with an `index.md` of its own, is kept, since another index lists it, and so is a link to anything but Markdown, and a gone line with lines indented under it, which are the person's own.
  - So a record listed in both a parent index and a nearer one, once removed, loses only the nearer one's line; the parent's is kept, since `okf index` can't tell it from a line the person wrote.
  - Markdown here means a name ending in `.md` exactly, as a record's does, so a gone `old.MD` is kept, and so is a gone `index.md` or `log.md`, which is never a record.
  - **Rejected:** dropping a gone line only in the index's own folder, as this record first read; a bundle with one root index over records in subfolders would then keep every removed record's line.
  - **Rejected:** dropping a gone line anywhere below, as the code did before [#247]; that dropped a line a deeper `index.md` lists, which may be the person's own, such as a link to a moved file.
- **It edits only `index.md` files that exist.** An index listing a record it can't read is refused, since its line can't be written, and so is a symlinked one, as records are.
- **`--check` writes nothing and exits `1` when an index is out of date**; a sync that writes exits `0`, and any refusal exits `1`.
- **The tag index sits between `<!-- tag-index:start -->` and `<!-- tag-index:end -->`**, the markers safe-fns' own script used, so its index needs no edit to switch.
  - Each tag, sorted, then a link to each of the index's records that carries it, sorted by title.
  - A tag's meaning is kept from the line already there; a tag no record carries stays, with a placeholder line, so the vocabulary never loses one unseen.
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
- [How a record's tags are laid out](tags-layout.md)
- [What `okf init` writes, and how it keeps the agent block current](init.md)

[^index-sync]: `src/index-sync.ts`, the rewrite of one `index.md`.

[^index-read]: `src/index-read.ts`, an index's body read into lines and runs of record lines.

[^index-links]: `src/index-links.ts`, the file a record line's link names, and whether this index would list a record there.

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
