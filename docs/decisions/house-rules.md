---
type: Decision
title: "Which house rules okf check runs, and how a repo turns them on"
description: "`okf check` runs okf-tools' own `H` rules on conventions the spec leaves open, tags, key order, index lines, uncited or unsorted sources, wikilinks, unlinked issues, unquoted values and unsorted link definitions, each off until `okf.rules` names it at `warn` or `error`, as ESLint takes rules, or its `recommended` preset turns it on; a convention upstream's validate.py checks, such as a footnote with no source or a broken link, is a spec rule instead."
tags:
  - checks
  - config
  - eslint
  - index
  - links
  - okf-check
  - paths
  - spec
  - tags
  - upstream
  - validation
sources:
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which reads the okf block of package.json
  - id: format-quotes
    resource: ../../src/frontmatter/format-quotes.ts
    title: src/frontmatter/format-quotes.ts, the quoting rules' reader and fix
  - id: house-rules
    resource: ../../src/house-rules.ts
    title: src/house-rules.ts, the opt-in house rules
  - id: house-rules-config
    resource: ../../src/house-rules-config.ts
    title: src/house-rules-config.ts, which reads okf.rules
  - id: house-rules-preset
    resource: ../../src/house-rules-preset.ts
    title: src/house-rules-preset.ts, the recommended preset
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
  - id: issue-links
    resource: ../../src/issue-links.ts
    title: src/issue-links.ts, the issue-links rule and its fix
  - id: link-definitions
    resource: ../../src/link-definitions.ts
    title: src/link-definitions.ts, the link-definitions-sorted rule and its fix
  - id: markdown-lines
    resource: ../../src/markdown-lines.ts
    title: src/markdown-lines.ts, a body's lines with code and HTML masked
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: spec-checks
    resource: ../../src/spec-checks.ts
    title: src/spec-checks.ts, the checks the spec rules call
  - id: spec-readers
    resource: ../../src/spec-readers.ts
    title: src/spec-readers.ts, the readers okf check's rules share
  - id: spec-rules
    resource: ../../src/spec-rules.ts
    title: src/spec-rules.ts, the rules the spec states
  - id: validate-py
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/skills/okf-generate/scripts/validate.py
    title: Upstream's validate.py, at the pinned commit
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-15T18:13:53Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T18:15:50Z" }
  - { by: "human:jjloneman", at: "2026-12-14T20:03:29Z" }
  - { by: "human:jjloneman", at: "2026-12-15T03:06:15Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T18:59:11Z" }
---

# Which house rules okf check runs, and how a repo turns them on

Repos enforce conventions the spec leaves open by hand: tags from one vocabulary, an index that lists every record, a footnote for every source. #46 makes them rules `okf check` runs, off until a repo asks. OKF v0.3 came out while it was planned, and its repo's own checker, `validate.py`[^validate-py], already checks two of them, so the plan moved with it.

## Decision

As of 2026-11-26, from `src/house-rules.ts`[^house-rules] (since [#221], with reading `okf.rules` in `src/house-rules-config.ts`[^house-rules-config]), `src/issue-links.ts`[^issue-links], `src/spec-rules.ts`[^spec-rules] (since [#220], with its checks in `src/spec-checks.ts`[^spec-checks]), `src/index-sync.ts`[^index-sync] (since [#219], with `src/index-read.ts`[^index-read] and `src/index-write.ts`[^index-write]), and `src/config.ts`[^config]:

- **Every house rule is off until `okf.rules` names it**, or its `recommended` preset turns it on, so a bundle the spec calls conformant never fails on a convention its repo didn't choose.
- **`okf.rules` can name the `recommended` preset**, as of 2026-12-14 ([#401]), from `src/house-rules-preset.ts`[^house-rules-preset]: `"recommended"` alone, or an object with `"extends": "recommended"` and the repo's own settings on top.
  - It turns on, each at `error`, every rule whose fix runs safely with no one watching and keeps a sign-off: `tags-sorted`, `sources-sorted`, `tags-layout` with `block`, `key-order` with `type`, `title`, `description`, `resource` and `tags` first, as §4.1's template lists them[^okf-spec], the three index rules, `text-quoted`, `trust-quoted` and `link-definitions-sorted`.
  - The rules that need a person's judgment or the repo's own option stay off: `tags-vocabulary`, `tags-kebab-case`, `tags-count`, `tags-required`, `source-uncited`, `wikilink` and `issue-links`, which needs the repo's issues URL.
  - A setting on top wins, as ESLint reads its configs: a level alone keeps the preset's options, `[level, { options }]` replaces them, and `"off"` turns the rule off. An unknown preset is refused, as an unknown rule is.
  - It's expanded before the rules are read one by one, so every reader of `okf.rules` sees plain settings.
  - **Rejected:** the preset at `warn`. A warning never fails CI, so a repo adopting it would never learn its records drifted; every rule in it has a fix, so `error` costs one `okf check --fix` run.
  - **Rejected:** `tags-layout` with `flow`, as §4's examples write tags. The fix writes only block lists.
  - This repo turns it on, with `issue-links` on top, as of [#401].
- **A rule takes a level, `off`, `warn` or `error`, or `[level, { options }]`**, as ESLint takes rules, in the `okf` block of `package.json`.
  - **Rejected:** a key per rule at the top of the `okf` block, such as `okf.tagVocabulary`. The block would grow a key for every rule, and nothing would group them.
  - **Rejected:** an object per rule, `{ "level": "warn", "max": 10 }`. ESLint's pair is the shape users already know, and a level alone stays a string.
- **A name, level or option `okf check` doesn't know refuses the config**[^house-rules-config], so a typo can't silently leave a rule off.
  - Since [#245], the rules' names are listed once, as `HOUSE_RULE_NAMES` in `src/house-rules-config.ts`[^house-rules-config], which the rules' table is keyed by, so reading `okf.rules` never loads the rules themselves.
- **Codes start with `H`**, a range `validate.py` doesn't use, like the trust rules' `T`.
- **The rules, as of 2026-11-28:**
  - tags: `tags-required`, `tags-sorted`, `tags-kebab-case`, `tags-vocabulary` with its `tags`, `tags-layout` with `block`, `flow` or `any` (the default; see [How a record's tags are laid out](tags-layout.md)), and `tags-count` with `min` and `max`, by default 5 and 10, from #66;
  - keys: `key-order` with its `order`, from #47 (see [What okf check --fix fixes, and how it writes](fixes.md));
  - index: `index-entry-missing`, `index-entry-stale` and `index-entry-order`;
  - sources: `source-uncited`, a `sources` entry no footnote cites, and `sources-sorted`, the first entry whose `id` sorts before the one above it, from #150;
  - links: `wikilink`, a `[[wikilink]]`, which §6.1 says isn't a link[^okf-spec], and `issue-links` with its `url`, an issue cited as `#N` that no link points to, from #168, and `link-definitions-sorted`, from [#401];
  - quoting: `text-quoted`, an unquoted top-level `title` or `description`, and `trust-quoted`, an unquoted `by` or `at` in `generated` or a `verified` event, from [#401].
- **`text-quoted` and `trust-quoted` ask for quotes of either kind**, as of 2026-12-14 ([#401]), from `src/frontmatter/format-quotes.ts`[^format-quotes]:
  - §4 says producers "SHOULD quote values that look like numbers or booleans"[^okf-spec]; read by the YAML 1.2 core schema ([#382]), an unquoted `1.0` or `true` is one, and an unquoted `null`, `~` or nothing is no value at all (§11.2), while a `: ` or ` #` inside a value breaks it. A quoted value always reads as written.
  - A plain scalar is unquoted; a block scalar and either quote style read as written, and a null or empty value reads as absent, so none is reported.
  - The fix writes double quotes, or single ones when the text holds a `"` and nothing else needs an escape, the quotes Prettier 3's YAML printer leaves as they are, read from its source on 2026-12-14; every value okf-tools writes quoted goes through the same writer.
  - **Rejected:** requiring double quotes always, as [#401] first said. Prettier rewrites `"A \"word\""` as `'A "word"'`, tried, so a hook running both would flip it forever.
  - **Rejected:** requiring exactly the form Prettier's defaults leave. `okf verify` and `okf touch` would have to write it too, and a repo with Prettier's `singleQuote: true` would fight it forever, tried.
  - **Rejected:** quoting only `description`. `title` carries the same risks.
  - §4 also says a producer "SHOULD NOT re-serialize values that it did not change"[^okf-spec]: the fix rewrites only the values the rules report, by position, so this is a trade-off a repo takes by turning them on.
- **`link-definitions-sorted` reads only the definitions that end a body**, as of 2026-12-14 ([#401]), from `src/link-definitions.ts`[^link-definitions]: each whole on one line, unindented, after the body's last other block, with blank lines allowed between them.
  - Labels sort as CommonMark matches them, ignoring case, a run of digits by its value and the rest by code unit, with no locale, unlike `tags-sorted`, which compares by code unit alone, so `[#9]` comes before `[#10]` on every machine.
  - **Rejected:** `Intl.Collator` or `localeCompare`. The order would follow the machine's ICU data, so two machines could sort the same lines apart.
  - **Rejected:** sorting footnote definitions too, by label or by first citation. The trivial-edit check reads a footnote's text as content, so moving one fails `T006` on a signed-off record, tried; GitHub numbers footnotes by first citation, so their order never shows.
- **`sources-sorted` is off by default, like the rest**, though this repo turns it on: some repos list a record's main source first, and that order carries meaning.
  - It compares `id`s by code unit, as `tags-sorted` compares tags, and passes over an entry with no `id`[^spec-readers].
- **`issue-links` takes the URL an issue's number follows**, such as `https://github.com/jjloneman/okf-tools/issues/`, and has no default, so a repo names its own tracker; this repo turns it on at `error`, after #167's review found a `#160` with no link.
  - **Rejected:** a `repo` option, `owner/name`, that builds a GitHub URL. A `url` works for any tracker whose issue URLs end in the number after a `/`.
- **A link counts by its target alone**, `url` then the number, ending there or at a `#`, `/` or `?`, whatever its text says; the prefix is matched as written, so an `http:` link under an `https:` `url` doesn't count.
  - Under a `url` ending in `issues/`, the same number under `pull/` counts too: GitHub redirects an issue's URL to its pull request's and back, tried on 2026-11-28, so a PR linked as `pull/N` is linked.
  - **Rejected:** matching a link's text, `[#N]`, alone. A link to another repo's `#N` would count.
  - **Rejected:** needing both the text and the target. A link such as `[the review thread](…/pull/2)` would fail though it links the PR.
- **What counts as citing an issue:** a `#N` in the body, outside code, not right after a letter, a digit, a `/`, a `#` or `&`, and not followed by a letter, a digit, or a `-` and one of those.
  - So an anchor such as `a.md#2`, `C#3`, an entity such as `&#4;`, and `owner/repo#5`, which names another repo's issue, aren't citations.
  - Emphasis such as `_#12_` and a range such as `#12-#14` still cite it.
  - A `#N` inside a link's text, inline, full, collapsed or shortcut reference-style, points where its link does, so it's never reported; a reference-style link is a link only when the record defines its label, as of #211; a reference definition, `[label]: url`, and an autolink, `<url>`, link like an inline link, but not inside HTML, such as a comment, as of #211; and a `#N` inside an HTML comment, or a tag closed on its line, cites nothing, since it never shows as text, as of 2026-12-02, from `src/markdown-lines.ts`[^markdown-lines].
  - It reads an HTML block as `okf mv` reads one, as of [#439], inside a blockquote or a list item too, where the block ends with it[^markdown-lines], and a reference definition whose URL is on the line after its label, through the reader `W115` and `okf mv` share[^spec-readers].
  - As of [#451], a `#N` in a definition's title cites nothing, even when the title is on lines of its own, since a page shows a title only as a tooltip, where a link can't go, and neither does one in a `<pre>`, `<script>`, `<style>` or `<textarea>` block, or in one that starts with `<?`, `<!X` or `<![CDATA[`, whose lines read as code, the one that ends it whole[^markdown-lines].
  - **Rejected:** reading bare URLs and HTML anchors as links. Records link in Markdown, and recognizing a bare URL's end is guesswork.
  - The frontmatter isn't read: a `sources` entry citing an issue is evidence for a claim, while the Links section is where a reader follows the issue.
  - Each issue is reported once, on the line of its first mention, since one Links line clears them all.
- **`okf check --fix` links an unlinked issue reference-style, as `[#N]` with its definition at the end of the record**, since #211 (see [What okf check --fix fixes, and how it writes](fixes.md)); it adds no `## Links` line, which needs a description of what the issue settled, which only the record's author can write.
  - **Rejected:** adding `- [#N](url)` with no description. It would pass the rule with a line that says nothing, in a section another tool doesn't own.
- **The vocabulary is `tags-vocabulary`'s own option**, a list in `package.json`.
  - **Rejected:** reading it from the tag index in `index.md`. `okf index` adds every tag a record carries there, so it would never refuse one.
- **The index rules judge an index against what `okf index` would write**, so running it clears them all.
  - Both find a record's index by the same rule, `src/index-nearest.ts`[^index-nearest]: the nearest `index.md` the bundle holds, so an index git ignores or `okf.exclude` leaves out is never the one a finding asks for ([#256]).
  - "A description that differs" covers the title too, since `okf index` rewrites both.
  - A line a formatter wrapped is judged with the lines it wraps onto, by the same test `okf index` keeps a line by, so a wrapped line that reads as its record does passes `index-entry-stale` and `okf index --check` alike ([#270], see [How okf index keeps an index.md in step with its records](index-sync.md)).
  - A line whose record is gone is `W115`'s, which already reports a link in an `index.md` to nothing.
  - Each is reported on the record, naming its index line, since a change to the record is what usually puts its line out of date, and `--changed` reports only on what a branch changed.
    - **Rejected:** reporting a stale or misordered line on the index, where the fix goes. A branch that retitles a record leaves the index alone, so `--changed` would drop the finding.
  - The order rule names the line that sorts before the line above it, the one that moved, not the first line out of the sorted order.
  - An index `okf index` can't read, such as one with a tag-index marker that never closes, is reported under each index rule turned on, so none passes it silently.
  - This repo turns all three index rules on at `error`, as of 2026-12-10 ([#314]): [#312], the PR for [#311], reworded a record's `description` and left its `index.md` line stale, and only review caught it.
- **What upstream checks is a spec rule, with upstream's code, not a house rule:**
  - a footnote with no `sources` entry by that `id` is `W108`, always on;
  - a broken link is `W115`, now in records' bodies too, not only in `index.md`;
  - **Rejected:** keeping house versions of both, as #46 first planned. Two rules for one problem report it twice, or disagree.
- **A link resolves as v0.3 reads it**[^spec-checks]: from its file's folder, or from the bundle root with a leading `/` (§6), in every bundle; v0.2's fallback to the bundle root is for path fields only (§6.2), as [#385] settled.
  - **Rejected:** accepting both readings in every bundle, as #46 first planned. v0.3 settled the question, and v0.2's reading is only a fallback.
  - **Rejected:** falling back for links too in a v0.2 bundle, as [#46]'s owner-approved comment on v0.3 had it, so an old bundle's links didn't all warn. §6.2 gives the fallback to path fields only, upstream reads a link from its file alone, and `okf migrate` rewrites such links once ([#385]).
- **`superseded_by` must resolve**: `W116` when it resolves to nothing, `W119` when it resolves only through v0.2's fallback, and `W123` when the record isn't `status: deprecated`, as `validate.py` reports them; as of [#384], `W116` and `W119` check every path field §6.2 names, not only `superseded_by` (see [How okf check numbers, ranks and reports its rules](check-rules.md)).

## Why

- A house rule is a choice, so a default of off keeps `okf check`'s exit code a statement about the spec, not about one repo's taste.
- Every option is tested and documented for good, so the config stays one level deep, with options only where a rule needs them.
- Users who run both `okf check` and `validate.py` should see each finding once, under one code.

## Consequences

- `okf check --fix` fixes what these rules find where the fix is mechanical, such as sorted tags, `tags-layout: block` and an unlinked issue (see [What okf check --fix fixes, and how it writes](fixes.md)).
- The okf-record skill's tag audit reads `tags-count`'s findings to find sparse records when the rule is on, and otherwise counts each record's tags itself (#66).
- The other path fields `validate.py` checks, `resource`, `computation`, `executor.resource` and `attester.resource`, wait; `T008` already fails a missing `sources[].resource` in the repo.

## Links

- [#46] — the house rules, with the comment that aligned them with v0.3.
- [#47] — `key-order`, and the fixes.
- [#65] — `tags-layout`.
- [#66] — `tags-count`, and the tag audit that reads it.
- [#150] — `sources-sorted`.
- [#167] — the PR whose review found `#160` unlinked.
- [#168] — `issue-links`.
- [#211] — fixing `issue-links` with a reference-style link.
- [#219] — the split of `src/index-sync.ts` into reading and writing an index.
- [#220] — the split of `src/spec-rules.ts`, which moved the checks `SPEC_RULES` calls to `src/spec-checks.ts`.
- [#221] — the split of `src/house-rules.ts`, which moved reading `okf.rules` to `src/house-rules-config.ts`.
- [#245] — the rules' names listed once, in `src/house-rules-config.ts`, so it imports nothing from `src/house-rules.ts`.
- [#256] — the index rules find a record's index by the rule `okf index` follows, over the indexes the bundle holds.
- [#270] — the index rules read a wrapped index line with the lines it wraps onto.
- [#311] — the issue [#312] closed.
- [#312] — the PR whose reworded `description` left an index line stale, which only review caught.
- [#314] — this repo turns the three index rules on at `error`.
- [#382] — frontmatter read by the YAML 1.2 core schema, which is why an unquoted value can read as a number.
- [#385] — links read without v0.2's fallback, as §6.2 says.
- [#384] — `W116` and `W119` on every path field, not only `superseded_by`.
- [#401] — the `recommended` preset, the quoting rules and `link-definitions-sorted`.
- [#439] — HTML blocks, and definitions over two lines, read by `issue-links` as `okf mv` reads them.
- [#451] — a definition's title, and the text of `<pre>` and the like, read as citing nothing.

[^okf-spec]: The OKF v0.3 text okf-tools follows.

[^validate-py]: The checker in the spec repo's `okf-generate` skill.

[^house-rules]: `src/house-rules.ts`, the opt-in house rules.

[^house-rules-config]: `src/house-rules-config.ts`, which reads `okf.rules`.

[^house-rules-preset]: `src/house-rules-preset.ts`, the `recommended` preset and its expansion.

[^format-quotes]: `src/frontmatter/format-quotes.ts`, the quoting rules' reader and fix.

[^link-definitions]: `src/link-definitions.ts`, the `link-definitions-sorted` rule and its fix.

[^spec-rules]: `src/spec-rules.ts`, the rules the spec states.

[^spec-checks]: `src/spec-checks.ts`, the checks the spec rules call, in upstream's wording.

[^spec-readers]: `src/spec-readers.ts`, the readers `okf check`'s rules share.

[^index-sync]: `src/index-sync.ts`, the rewrite of one `index.md`.

[^index-nearest]: `src/index-nearest.ts`, the nearest held `index.md` to a path, up to the bundle that owns it.

[^index-read]: `src/index-read.ts`, which lines of an index are record lines.

[^index-write]: `src/index-write.ts`, each record line as written, and the order of a run.

[^issue-links]: `src/issue-links.ts`, the `issue-links` rule and its fix.

[^config]: `src/config.ts`, which reads the `okf` block of `package.json`.

[^markdown-lines]: `src/markdown-lines.ts`, a body's lines with code and HTML masked.

[#46]: https://github.com/jjloneman/okf-tools/issues/46
[#47]: https://github.com/jjloneman/okf-tools/issues/47
[#65]: https://github.com/jjloneman/okf-tools/issues/65
[#66]: https://github.com/jjloneman/okf-tools/issues/66
[#150]: https://github.com/jjloneman/okf-tools/issues/150
[#167]: https://github.com/jjloneman/okf-tools/pull/167
[#168]: https://github.com/jjloneman/okf-tools/issues/168
[#211]: https://github.com/jjloneman/okf-tools/issues/211
[#219]: https://github.com/jjloneman/okf-tools/issues/219
[#220]: https://github.com/jjloneman/okf-tools/issues/220
[#221]: https://github.com/jjloneman/okf-tools/issues/221
[#245]: https://github.com/jjloneman/okf-tools/issues/245
[#256]: https://github.com/jjloneman/okf-tools/issues/256
[#270]: https://github.com/jjloneman/okf-tools/issues/270
[#311]: https://github.com/jjloneman/okf-tools/issues/311
[#312]: https://github.com/jjloneman/okf-tools/pull/312
[#314]: https://github.com/jjloneman/okf-tools/issues/314
[#382]: https://github.com/jjloneman/okf-tools/issues/382
[#384]: https://github.com/jjloneman/okf-tools/issues/384
[#385]: https://github.com/jjloneman/okf-tools/issues/385
[#401]: https://github.com/jjloneman/okf-tools/issues/401
[#439]: https://github.com/jjloneman/okf-tools/issues/439
[#451]: https://github.com/jjloneman/okf-tools/issues/451
