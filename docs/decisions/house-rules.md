---
type: Decision
title: "Which house rules okf check runs, and how a repo turns them on"
description: "`okf check` runs okf-tools' own `H` rules on conventions the spec leaves open, tags, key order, index lines, uncited or unsorted sources, wikilinks, unlinked issues, unquoted values, unsorted link definitions and records that need a sign-off but aren't drafts, each off until `okf.rules` names it at `warn` or `error`, as ESLint takes rules, or a preset, `recommended` or `recommended-tags`, turns it on; a convention upstream's validate.py checks, such as a footnote with no source or a broken link, is a spec rule instead."
tags:
  - checks
  - config
  - eslint
  - links
  - okf-check
  - paths
  - status
  - tags
  - validation
  - verification
sources:
  - id: cli-context
    resource: ../../src/cli/context.ts
    title: src/cli/context.ts, which reads the signers a rule judges by
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which reads the okf config, from okf.config.json or package.json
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
    title: src/house-rules-preset.ts, the presets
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
  - id: unsigned-record
    resource: ../../src/unsigned-record.ts
    title: src/unsigned-record.ts, the unsigned-not-draft rule
  - id: validate-py
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/skills/okf-generate/scripts/validate.py
    title: Upstream's validate.py, at the pinned commit
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-24T22:53:09Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T18:15:50Z" }
  - { by: "human:jjloneman", at: "2026-12-14T20:03:29Z" }
  - { by: "human:jjloneman", at: "2026-12-15T03:06:15Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:45:57Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
  - { by: "human:jjloneman", at: "2026-12-17T06:40:08Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:22:01Z" }
  - { by: "human:jjloneman", at: "2026-12-19T05:35:58Z" }
  - { by: "human:jjloneman", at: "2026-12-19T23:18:44Z" }
  - { by: "human:jjloneman", at: "2026-12-25T06:06:04Z" }
---

# Which house rules okf check runs, and how a repo turns them on

Repos enforce conventions the spec leaves open by hand: tags from one vocabulary, an index that lists every record, a footnote for every source. #46 makes them rules `okf check` runs, off until a repo asks. OKF v0.3 came out while it was planned, and its repo's own checker, `validate.py`[^validate-py], already checks two of them, so the plan moved with it.

## Decision

As of 2026-11-26, from `src/house-rules.ts`[^house-rules] (since [#221], with reading `okf.rules` in `src/house-rules-config.ts`[^house-rules-config]), `src/issue-links.ts`[^issue-links], `src/spec-rules.ts`[^spec-rules] (since [#220], with its checks in `src/spec-checks.ts`[^spec-checks]), `src/index-sync.ts`[^index-sync] (since [#219], with `src/index-read.ts`[^index-read] and `src/index-write.ts`[^index-write]), and `src/config.ts`[^config]:

- **Every house rule is off until `okf.rules` names it**, or a preset it names turns it on, so a bundle the spec calls conformant never fails on a convention its repo didn't choose.
- **`okf.rules` can name the `recommended` preset**, as of 2026-12-14 ([#401]), from `src/house-rules-preset.ts`[^house-rules-preset]: `"recommended"` alone, or an object with `"extends": "recommended"` and the repo's own settings on top.
  - It turns on, each at `error`, every rule whose fix runs safely with no one watching and keeps a sign-off: `tags-sorted`, `sources-sorted`, `tags-layout` with `block`, `key-order` with `type`, `title`, `description`, `resource` and `tags` first, as §4.1's template lists them[^okf-spec], the three index rules, `text-quoted`, `trust-quoted` and `link-definitions-sorted`.
  - **It also turns on `unsigned-not-draft`, the one rule in it no fix clears**, as of 2026-12-16 ([#491]), the owner's call: the rule guards sign-offs, which every repo that uses okf-tools to sign records off wants, and its finding says what to do.
    - **Rejected:** leaving it out, so the preset's promise stays "one `okf check --fix` clears it". Each repo would have to learn of the rule to be guarded by it, and a workflow that runs the latest release refuses a config that names a rule the release doesn't have yet, where the preset's name is one it knows.
  - The rules that need a person's judgment or the repo's own option stay off under it: `tags-vocabulary`, `tags-kebab-case`, `tags-count`, `tags-required`, `source-uncited`, `wikilink` and `issue-links`, which needs the repo's issues URL.
  - A setting on top wins, as ESLint reads its configs: a level alone keeps the preset's options, `[level, { options }]` replaces them, and `"off"` turns the rule off. An unknown preset is refused, as an unknown rule is.
  - It's expanded before the rules are read one by one, so every reader of `okf.rules` sees plain settings.
  - **Rejected:** the preset at `warn`. A warning never fails CI, so a repo adopting it would never learn its records drifted; every rule in it but `unsigned-not-draft` has a fix, so `error` costs one `okf check --fix` run.
  - **Rejected:** `tags-layout` with `flow`, as §4's examples write tags. The fix writes only block lists.
  - This repo turned it on, with `issue-links` on top, as of [#401], until it moved to `recommended-tags` ([#500]).
- **`okf.rules` can also name the `recommended-tags` preset**, as of 2026-12-17 ([#499]), the owner's call[^house-rules-preset]: `recommended`'s every setting, plus `tags-required`, `tags-kebab-case`, and `tags-count` with 5 to 10, each at `error`. [How many tags a record should have](tag-count.md) says why those rules, why 5 to 10, and what was rejected.
  - It's named and extended as `recommended` is, and built from it in code, so the two can't drift apart.
  - No fix can choose a tag, so a repo that adopts it retags the records it reports by hand, or with the okf-record skill's tag audit, which takes only the records outside the count, not one whose only fault is a tag that isn't kebab-case.
  - A record with no tags gets two findings, `tags-required`'s and `tags-count`'s, since a repo can turn either on alone. **Rejected:** hiding one while the other is on, which would make a rule's findings depend on another rule's setting.
  - **This repo turns it on, with `issue-links` on top**, as of 2026-12-19 ([#500]). It named the three rules on top of `recommended` until 0.9.0, the first release with the preset, was on npm, since its sign-off and dashboard workflows run the latest release, and 0.8.0 refuses a preset it doesn't know, tried on 2026-12-17.
- **A rule takes a level, `off`, `warn` or `error`, or `[level, { options }]`**, as ESLint takes rules, in `okf.rules` in the okf config, `okf.config.json` or the `okf` key of `package.json` (see [Where okf-tools reads its settings](config-file.md)).
  - **Rejected:** a key per rule at the top of the okf config, such as `okf.tagVocabulary`. The config would grow a key for every rule, and nothing would group them.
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
  - quoting: `text-quoted`, an unquoted top-level `title` or `description`, or one there or in a `sources` entry that a ` #` cuts short, and `trust-quoted`, an unquoted `by` or `at` in `generated` or a `verified` event, from [#401];
  - sign-offs: `unsigned-not-draft`, a record no current sign-off covers whose `status` isn't `draft` or `deprecated`, from [#491].
- **`unsigned-not-draft` judges a record as `okf status` does, once for each signer**, as of 2026-12-16 ([#491]), from `src/unsigned-record.ts`[^unsigned-record]. Nothing else fails such a record: the sign-off comment and the `⏳ OKF drafts` status read drafts alone, so a signed-off record edited, re-stamped and left `stable` merged with no current sign-off and no mention.
  - It fails a record that's `stable`, has no `status`, which OKF reads as `stable` (§5.4)[^okf-spec], or has one OKF doesn't define, when it changed since its sign-off, was never signed off by a signer the config names, or has a `generated.at` or a sign-off dated ahead of the clock, or a sign-off whose time can't be read.
  - It passes a record whose only change is in a file it cites, or whose `stale_after` passed, since its text is still the one signed off; `T007` and `I201` note those.
  - It passes a `deprecated` record, which is retired, and `I204` still notes one whose sign-off is out of date.
  - **Every actor in `okf.verifiedBy` and `okf.signers` counts**, as on the dashboard. **Rejected:** `okf.verifiedBy` alone, as `okf status` reads it: a sign-off a second signer makes on GitHub would fail the check it was made to pass.
  - The signers are read only while the rule is on, and one that isn't an actor then stops `okf check`, `okf format` and `okf hook`, naming it[^cli-context]. With no signer named, the rule finds nothing. **Rejected:** refusing that config, which would break `"rules": "recommended"` in a repo that signs nothing off.
  - While it's on, `I204` isn't reported for a record it reports (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - Its finding says to run `okf touch --draft` only on a record someone edited, or one whose `generated.at` is ahead of the clock, which a re-stamp corrects. On any other, a re-stamp would claim an edit that never happened, so it says to write `status: draft` by hand.
    - A status OKF doesn't define is always replaced by hand, since `okf touch --draft` keeps it. The finding adds `okf touch` only in those two cases, or when a sign-off still counts, such as one by an actor the config doesn't name, since `T006` then asks for a re-stamp.
  - **Rejected:** a fix under `--fix`, which would change a record's `status`, where every other fix leaves what a record says, and its sign-off, as they were.
  - **Rejected:** a trust rule, always on, or one set through `okf.drafts`. A repo that signs nothing off would fail on every record it has.
- **`text-quoted` and `trust-quoted` ask for quotes of either kind**, as of 2026-12-14 ([#401]), from `src/frontmatter/format-quotes.ts`[^format-quotes]:
  - §4 says producers "SHOULD quote values that look like numbers or booleans"[^okf-spec]; read by the YAML 1.2 core schema ([#382]), an unquoted `1.0` or `true` is one, and an unquoted `null`, `~` or nothing is no value at all (§11.2), while a `: ` or ` #` inside a value breaks it. A quoted value always reads as written.
  - A plain scalar is unquoted; a block scalar and either quote style read as written, and a null or empty value reads as absent, so none is reported.
  - **`text-quoted` reports a `title` or `description` a ` #` cuts short with a message of its own**, as of 2026-12-24 ([#550]), since YAML reads `Fix issue #12 in the parser` as "Fix issue", and the rest as a comment. It says to quote the whole text by hand, or only the value if the rest is a comment.
    - The ` #` may be on the value's line, start an indented line below it, or stand before text wrapped onto the next line. A comment at the key's own column, or after a flow mapping's comma, cuts nothing.
    - It covers a `sources` entry's `title` and `description` too, but only when one is cut short: an unquoted source title that reads whole isn't reported.
    - A value that's only a comment, as in `title: #12`, reads as absent, so it isn't reported here.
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
- **The vocabulary is `tags-vocabulary`'s own option**, a list in the okf config.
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
- [#491] — `unsigned-not-draft`, and the `recommended` preset turning it on.
- [#499] — the `recommended-tags` preset, and this repo's three tag rules.
- [#500] — this repo's switch to the preset, once 0.9.0 had it.
- [#550] — text a ` #` cuts short, reported and never quoted by the fix.

[^okf-spec]: The OKF v0.3 text okf-tools follows.

[^validate-py]: The checker in the spec repo's `okf-generate` skill.

[^house-rules]: `src/house-rules.ts`, the opt-in house rules.

[^house-rules-config]: `src/house-rules-config.ts`, which reads `okf.rules`.

[^house-rules-preset]: `src/house-rules-preset.ts`, the presets and their expansion.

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

[^config]: `src/config.ts`, which reads the okf config, from `okf.config.json` or the `okf` key of `package.json`.

[^markdown-lines]: `src/markdown-lines.ts`, a body's lines with code and HTML masked.

[^unsigned-record]: `src/unsigned-record.ts`, the `unsigned-not-draft` rule.

[^cli-context]: `src/cli/context.ts`, whose `readRuleSigners` reads the signers a rule judges by.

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
[#491]: https://github.com/jjloneman/okf-tools/issues/491
[#499]: https://github.com/jjloneman/okf-tools/issues/499
[#500]: https://github.com/jjloneman/okf-tools/issues/500
[#550]: https://github.com/jjloneman/okf-tools/issues/550
