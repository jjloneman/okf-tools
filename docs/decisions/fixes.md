---
type: Decision
title: "What okf check --fix fixes, and how it writes"
description: "`okf check --fix`, also `okf format`, fixes only the findings with one obvious fix, sorted tags, a block tags list, sorted sources, key order, index lines, unlinked issues, unquoted values, unsorted link definitions and a source git renamed with no change, moving text by position under verify's guards; it never changes what generated or verified say, only how they're quoted, refuses what it can't move safely, and commits nothing."
tags:
  - formatting
  - index
  - links
  - okf-check
  - okf-format
  - prettier
  - refusals
  - safety
  - tags
  - yaml
sources:
  - id: fix
    resource: ../../src/fix.ts
    title: src/fix.ts, which plans and writes the --fix fixes
  - id: footnote-follow
    resource: ../../src/footnote-follow.ts
    title: src/footnote-follow.ts, which rewrites a renamed path in a footnote's definition
  - id: frontmatter-format
    resource: ../../src/frontmatter/format.ts
    title: src/frontmatter/format.ts, the --fix formatting edits
  - id: frontmatter-format-quotes
    resource: ../../src/frontmatter/format-quotes.ts
    title: src/frontmatter/format-quotes.ts, the quoting fix
  - id: frontmatter-sources
    resource: ../../src/frontmatter/sources.ts
    title: src/frontmatter/sources.ts, which points sources at their renamed files
  - id: house-rules
    resource: ../../src/house-rules.ts
    title: src/house-rules.ts, the opt-in house rules
  - id: issue-links
    resource: ../../src/issue-links.ts
    title: src/issue-links.ts, the issue-links rule and its fix
  - id: link-definitions
    resource: ../../src/link-definitions.ts
    title: src/link-definitions.ts, the link-definitions-sorted rule and its fix
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-24T22:53:09Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T03:55:38Z" }
  - { by: "human:jjloneman", at: "2026-12-14T20:03:29Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T18:59:11Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:21:56Z" }
  - { by: "human:jjloneman", at: "2026-12-25T01:38:00Z" }
---

# What okf check --fix fixes, and how it writes

`okf check` reports house-rule findings that have one obvious fix, such as tags out of order, and a person fixed each by hand. #47 adds `okf check --fix`, also run as `okf format`, which makes those fixes. It writes records, so it carries the guards `okf verify` does, and it must never void a sign-off or fight Prettier.

## Decision

As of 2026-11-27, from `src/fix.ts`[^fix], `src/frontmatter/format.ts`[^frontmatter-format], `src/check.ts`, and `src/house-rules.ts`[^house-rules]:

- **It fixes only what `okf check` reported**, so the house rules `okf.rules` turns on and `okf.exclude` decide what it touches; then it reports what's left, with the same exit code `okf check` gives, so a refused fix counts by the findings it leaves.
  - Under `--changed`, it fixes the files the branch changed, the indexes that list them, and the records reported for citing a changed file.
  - A record with a `T007` finding, a source changed since it was written, is fixed like any other, and the finding stays: since [#144], `T007` counts only a commit that changes `generated` or adds or renews a `verified` entry as the record having seen its sources, and a fix does neither (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
    - It stays before the fix is committed too: `T007` falls back to the clock only while the record's `generated` differs from `HEAD`'s or its `verified` holds an entry `HEAD`'s doesn't, and a fix leaves both as they were, so an uncommitted change to the source still counts ([#151]).
  - **Rejected:** leaving such a record unfixed, in any mode, as #130 did, which #149 reversed. Before #144, any commit to a record counted as it having caught up with its source, so a fix's commit could hide a source change; since then the guard only kept house-rule findings unfixed.
  - **Rejected:** fixing every record whatever the rules say. A repo that didn't turn `tags-sorted` on didn't choose sorted tags.
- **The fixes, as of 2026-11-27:**
  - `tags-sorted` sorts `tags` in place, flow or block, keeping each tag's quotes;
  - `tags-layout` with `block` rewrites a flow `tags` list as a block list, two spaces in, one `- tag` per line, moving a comment after the list to the `tags:` line; `flow` has no fix, and stays a finding;
  - `sources-sorted`, `H013`, sorts `sources` by `id`, by code unit as `tags-sorted` compares tags, moving each entry's text as written, comments inside it included, and keeping two entries with the same `id` in their order (#150);
  - `key-order`, a new house rule, `H012`, puts the top-level keys its `order` lists first, in that order, and the rest after them in their own order;
  - `index-entry-missing`, `index-entry-stale` and `index-entry-order` write the index the rule judged, whole, as `okf index` would, its other stale lines and its tag index included;
  - `source-gone`, `T008`, when it names where git renamed the cited file with no change, points the `resource` there, as of 2026-12-03, from `src/frontmatter/sources.ts`[^frontmatter-sources], overwriting the value by position and keeping its quotes; it's the one trust-rule finding with a fix, since a rename with no change can't make a claim wrong (see [How okf check judges whether a sign-off still holds](trust-rules.md), [#242]). As of 2026-12-09, it does the same for a JavaScript or TypeScript module moved with no change but where its imports come from, which can't make one wrong either ([#263]).
    - **It rewrites the old path in the entry's `title` too**, as of 2026-12-09, from `src/frontmatter/sources.ts`[^frontmatter-sources], wherever the title names it whole, as the path from the repo root or as the `resource` was written, without its `#fragment` or `?query`, so a title such as `src/a.ts, which …` stays in step under the same exception ([#265]).
      - "Whole" means no path character, a letter or digit in any script, `_`, `.`, `/` or `-`, and no `:`, right before it, and none of those, and no `@`, right after it but a `.` that ends a sentence, so `src/a.tsx`, `lib/src/a.ts`, `HEAD~1:src/a.ts` and `src/a.ts@1.0` keep theirs; only a spelling with a `/` is matched, so a root file such as `LICENSE` never rewrites a word of prose.
      - Each match is replaced by position inside the title's own text, so its quotes, escapes and layout stay as written, and the result must mean the original with only those paths changed.
      - A title it can't rewrite that way, such as an alias, one that carries an anchor, or one that writes the path with an escape, is left as it is, and the `resource` is still rewritten, so a title never costs the fix it had before.
      - **Known limitation:** a title naming the path another way, such as `./src/a.ts` or `/src/a.ts` from a `resource` written from the repo root, keeps it, and so does a title whose `resource` was already rewritten, by hand or before this, since no `T008` reports it.
      - **Rejected:** leaving the title, and having `T008`'s message or the fix's output say it still names the old path. A person must still edit it by hand, and the stale title stays under the sign-off until they do.
      - **Rejected:** a house rule that warns when a `title` names another path than its `resource`. It'd be off until a repo turns it on, like every house rule, and a title may name another path on purpose, such as the file a source replaced.
      - **Rejected:** rewriting the whole title with the `resource`'s scalar writer, which wraps the new value in the old quotes, so a double-quoted title with an escape would be written wrong.
    - It runs before the house rules' frontmatter fixes, which read its result, and refuses a `resource` an alias names, one that carries an anchor or sits in an entry or a list that does, and a block scalar, so no other value changes with it.
    - **It rewrites the old path in the entry's footnote definition too**, as of 2026-12-15 ([#436]), from `src/footnote-follow.ts`[^footnote-follow], by the same rule as the `title`, so a rename leaves neither stale. `T006` reads a definition edited that way as link repair, so a signed-off record passes.
      - A definition that doesn't name the path, or whose label is defined twice or is the `id` of two entries, is left as it is, and the `resource` is still rewritten.
      - It writes nothing for a split, whose entry it doesn't write either.
    - It keeps `generated` and `status`, as the re-stamp exceptions allow a path that follows its file's rename, a module's with only its imports changed included (see [How okf new and okf touch stamp generated](new-and-touch.md)), and `T007` then skips the new path, so a signed-off record stays signed off.
  - `issue-links` links each issue the rule reported reference-style, as of 2026-12-02, from `src/issue-links.ts`[^issue-links]: every bare `#N` of it in the body, outside code and links, becomes `[#N]`, and `[#N]: <url>N` is defined once at the end of the record, after any footnotes (#211).
  - `link-definitions-sorted`, `H017`, sorts the one-line definitions that end the body by label, as of 2026-12-14, from `src/link-definitions.ts`[^link-definitions], dropping the blank lines between them; it runs after `issue-links`, and whenever `issue-links` changed the record, so the lines it appends land in order in one run ([#401]).
    - Each line moves with its own line break; a body whose last line had none gains one, as a formatter adds.
    - It refuses a label defined twice, since Markdown keeps the first, so the order would change a link, and a sort the trivial-edit check doesn't pass, such as one moving a definition's title, which counts as text, so a signed-off record stays signed off.
    - **Rejected:** moving footnote definitions too. The trivial-edit check reads a footnote's text as content, so moving one fails `T006` on a signed-off record, tried.
  - `text-quoted`, `H015`, and `trust-quoted`, `H016`, quote an unquoted `title` or `description`, and an unquoted `by` or `at` in `generated` or a `verified` event, as of 2026-12-14, from `src/frontmatter/format-quotes.ts`[^frontmatter-format-quotes] ([#401]).
    - It runs after the other frontmatter fixes, one value at a time, so a value it refuses never holds back another fix, and each is checked alone to mean the same by the YAML 1.2 core schema and as text.
    - It refuses a value carrying an anchor or a tag, and one that would read as something else quoted, such as `title: 1.0` or `description: true`, which the core schema reads as a number or a boolean; the finding says to quote it by hand if text was meant, as §4 asks.
    - It refuses a `title` or `description` that a ` #` cuts short, in the record or in a `sources` entry, and leaves its line byte for byte, as of 2026-12-24 ([#550]), since it can't tell a comment from text the writer meant to keep. Until then it quoted the short value, which made the loss look intended.
      - **Rejected:** quoting the whole line, comment included. It would turn a real comment into part of the title.
      - `trust-quoted` still quotes a `by` or `at` with a comment after it, and keeps the comment.
    - It writes double quotes, or single ones when the text holds a `"` and nothing else needs an escape, as Prettier's YAML printer leaves them (see [Which house rules okf check runs, and how a repo turns them on](house-rules.md)).
- **An unlinked issue is linked reference-style, as this repo's `AGENTS.md` asks of every issue number in Markdown**, since `[#N]` needs no words only the author can write.
  - Every bare mention of the issue is wrapped, not only the first, so the record reads the same way throughout; a `#N` already in brackets, `[#N]`, gets only its definition.
  - The definitions go after a blank line, even after other definitions, since a definition can't interrupt a paragraph, a footnote or an HTML block, and a line that only looks like a definition may be a paragraph's; they're sorted by number, and keep the line endings the record uses.
  - It doesn't add a `## Links` line: that needs a description of what the issue settled, which only the record's author can write (see [Which house rules okf check runs, and how a repo turns them on](house-rules.md)).
    - **Rejected:** adding `- [#N]` to `## Links` with no description. It would pass the rule with a line that says nothing, in a section another tool doesn't own.
  - **Rejected:** an inline link, `[#N](<url>N)`, at the first mention only. It leaves the other mentions bare, and repeats the URL in the prose.
- **A pull request's definition takes `url` too**, `…/issues/<n>`, since GitHub redirects it to `…/pull/<n>`, tried on 2026-11-28 (see [Which house rules okf check runs, and how a repo turns them on](house-rules.md)), so the fix needs no network.
  - **Rejected:** asking GitHub whether the number is a pull request. `okf check` runs offline and without a token, and a tracker that isn't GitHub can't be asked.
- **The fix links a record whose sign-off still counts too, keeping the sign-off**, as of [#387]: a link added around text already there is a link repair, which OKF v0.3 §5.2 says doesn't change `generated.at`, and `T006` reads it as a trivial edit (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - **Rejected:** refusing such a record and saying to re-stamp it with `okf touch`, run `okf format` again and sign it off again, as it did from 2026-12-02 until [#387], when `T006` failed any body change under a sign-off. It sent a signed-off record back for sign-off over a link.
  - **Rejected:** re-stamping `generated` in the fix. A fix never re-stamps, and has no author to record.
- **`key-order` is a house rule with an `order` option**, since a fix answers a finding, and a key order is a convention the spec leaves open.
  - Keys it doesn't list, unknown and `x-` keys included, are kept, after the listed ones, never dropped.
  - **Rejected:** keeping unlisted keys where they are and ordering only the listed ones around them. It leaves no single order to check against, and a key added later lands anywhere.
- **No UTC fix.** #47's plan listed UTC timestamps, but OKF v0.3's six timestamp keys (§5) take any RFC 3339 offset, not only UTC: a fix never changes `generated.at` or `verified[].at`, `okf verify --stale-in` already writes `stale_after` in UTC, and `sources[].last_modified` and `usage_window`'s `from` and `to` keep the time their writer gave.
- **It never changes what `generated` or `verified` say**, so a frontmatter fix never voids a sign-off, and never re-stamps `generated`, as upstream's okf-generate keeps `generated.at` on a format-only fix (#47's comment of 2026-11-25).
  - Since [#401], `trust-quoted`'s fix quotes their `by` and `at`, which the owner settled: a quote is formatting, which §5.2 says keeps `generated.at`, and every reader reads the value as before.
  - `okf status` reads a quoted stamp's time as it read it unquoted, `T007` reads a re-stamp by what a stamp means, so a quoted one isn't one, and `okf merge-driver` reads a record quoted on one side only as the same record (see [How okf merge-driver merges a record's sign-off stamps](merge-driver.md)).
  - **Rejected:** leaving `generated` and `verified` as written. A repo turning `trust-quoted` on would have to quote every signed-off record's stamps by hand.
  - The trust rule on a changed record (`T006`) passes every fix: as of [#490] it compares the frontmatter too, but by what each key says, so a sort, a quote or a block list isn't a change, and a `sources` path that follows its file's rename is let through; and it reads linking an issue, sorting the link definitions or a renamed path in a footnote's definition as a trivial edit, as above.
  - Sorting `sources` re-stamps nothing either: a footnote cites its source by `id`, so the order changes no claim, as a `tags` sort changes none. When #150 sorted every record's `sources` in this repo, each record the sort alone changed kept its `generated`, `status` and `verified`.
    - **Rejected:** re-stamping each record the sort moved, which would have sent 27 records back for sign-off over an order that means nothing.
- **A fix moves text by the positions the parser reports**, as `okf verify`'s edits do, and the result must parse to the original's meaning, its tags and its sources sorted and its keys in order when asked.
  - **Rejected:** a YAML round-trip. It rewrote 13 of the owner's records when tried for `okf verify` (see [How okf-verify writes and commits records](writes.md)).
  - Converting between flow and block is out of scope but for `tags`, as [How a record's tags are laid out](tags-layout.md) settled.
- **It refuses what it can't move safely**, naming the file and why, and leaves its findings in the report:
  - frontmatter `okf verify` would refuse: no frontmatter, YAML that isn't valid or whose meaning is ambiguous, a lone carriage return, or frontmatter that isn't a block mapping;
  - a `tags` list that's an alias, carries an anchor or a tag, holds anything but single values on one line each, or has a comment between its tags; to write it as a block, a quoted `tags` key, or anything but `:` between `tags` and the list, such as a comment;
  - a `sources` list that's an alias or a flow list, carries an anchor or a tag, has a comment before or between its entries, or after its last entry on the same line or on an indented line below it (a comment on the `sources:` line, or at the left edge after the list, stays where it is), or has entries that don't all start at the same column; or an entry that isn't a mapping or has no `id`, carries a tag, holds an anchor or an alias anywhere inside it, or ends in a block scalar, whose line break the entry moved after it would lose;
  - to order the keys, a comment line between two top-level keys, which could head either, or a key that's indented or isn't plain at the start of its line;
  - to link an issue, a `[#N]` already defined as a link somewhere else, which Markdown would follow instead of the definition added, or a definition that would land in a code block or a comment left open at the end of the record, which it finds by reading the result again;
  - to link an issue, a `#N` whose brackets could change the text around it: after a `\`, which would escape them, a `!`, which would make an image, or a `]`, which would make them a link's label; before a `(` or a `[`, which would join a link, or a `:` at the start of a line, which would make a definition; on a line indented as code; inside brackets that may be a link's text, from the start of its paragraph; or in the text of an HTML block or of a tag that runs past its line.
    - **Rejected:** wrapping it anyway and trusting the read-back. The read-back counts the new definition as a link, so it can't see that the text around it changed.
- **The writes keep `okf verify`'s guards:** strict UTF-8 reads, no write through a symlink, and only over a file still holding the text the check read; all or nothing, restoring the files already written when one fails; and it commits nothing.
- **The fixer and Prettier don't fight:** a test runs Prettier at its defaults over the fixer's output, with a 9-tag list in flow and block style, and expects no change, and the fixer leaves Prettier's own output alone.

## Why

- Every fix is mechanical, so a person fixing each by hand is time spent on nothing a reviewer needs to judge.
- Moving text by position keeps every byte outside a fix, so a fixed record's diff shows only the fix.
- A fix that re-stamped `generated` would void every sign-off it touched, and turn formatting into a reason to sign records off again.

## Links

- [#47] — `okf check --fix` and `okf format`, with the comment that aligned it with v0.3.
- [#65] — the block `tags` fix.
- [#130] — the first `okf check --fix`, which left a record with a `T007` finding unfixed.
- [#144] — counting only a record's re-stamps and sign-offs as having seen its sources.
- [#149] — fixing records with a `T007` finding, once #144 made a fix unable to hide a source change.
- [#150] — the `sources` sort.
- [#151] — judging an uncommitted edit by whether it re-stamps the record.
- [#211] — linking an unlinked issue reference-style.
- [#242] — pointing a source at the file git renamed it to with no change.
- [#263] — the same for a module moved with only its imports changed.
- [#265] — keeping a source's `title` in step with its rename.
- [#387] — linking an issue under a sign-off that still counts, since a link repair keeps `generated`.
- [#401] — quoting values, sorting the link definitions, and quoting `by` and `at` in `generated` and `verified`.
- [#436] — the old path rewritten in a renamed source's footnote definition.
- [#490] — `T006` comparing the frontmatter, which each fix still passes.
- [#550] — leaving text a ` #` cuts short for its writer to quote.
- [Which house rules okf check runs, and how a repo turns them on](house-rules.md) — the rules these fix.

[^fix]: `src/fix.ts`, which plans and writes the `--fix` fixes.

[^footnote-follow]: `src/footnote-follow.ts`, which rewrites a renamed path in a footnote's definition.

[^frontmatter-format]: `src/frontmatter/format.ts`, the `--fix` formatting edits.

[^frontmatter-sources]: `src/frontmatter/sources.ts`, which points `sources` at their renamed files.

[^house-rules]: `src/house-rules.ts`, the opt-in house rules.

[^issue-links]: `src/issue-links.ts`, the `issue-links` rule and its fix.

[^frontmatter-format-quotes]: `src/frontmatter/format-quotes.ts`, the quoting fix.

[^link-definitions]: `src/link-definitions.ts`, the `link-definitions-sorted` rule and its fix.

[#47]: https://github.com/jjloneman/okf-tools/issues/47
[#65]: https://github.com/jjloneman/okf-tools/issues/65
[#130]: https://github.com/jjloneman/okf-tools/pull/130
[#144]: https://github.com/jjloneman/okf-tools/issues/144
[#149]: https://github.com/jjloneman/okf-tools/issues/149
[#150]: https://github.com/jjloneman/okf-tools/issues/150
[#151]: https://github.com/jjloneman/okf-tools/issues/151
[#211]: https://github.com/jjloneman/okf-tools/issues/211
[#242]: https://github.com/jjloneman/okf-tools/issues/242
[#263]: https://github.com/jjloneman/okf-tools/issues/263
[#265]: https://github.com/jjloneman/okf-tools/issues/265
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#401]: https://github.com/jjloneman/okf-tools/issues/401
[#436]: https://github.com/jjloneman/okf-tools/issues/436
[#490]: https://github.com/jjloneman/okf-tools/issues/490
[#550]: https://github.com/jjloneman/okf-tools/issues/550
