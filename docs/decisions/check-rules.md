---
type: Decision
title: How okf check numbers, ranks and reports its rules
description: "`okf check` runs the spec rules on a pure engine, with upstream validate.py's codes and severities: an error only where OKF v0.3's §11.1 breaks conformance, a warning otherwise, and no finding for a key the spec doesn't define; it exits 1 on an error, or a warning under --strict, and annotates files in GitHub Actions."
tags:
  - case-sensitivity
  - checks
  - ci
  - exit-codes
  - github-actions
  - json
  - links
  - okf-check
  - paths
  - spec
  - upstream
  - validation
sources:
  - id: check-engine
    resource: ../../src/check-engine.ts
    title: src/check-engine.ts, the check engine
  - id: check-file
    resource: ../../src/check-file.ts
    title: src/check-file.ts, a file read once for every rule
  - id: check-report
    resource: ../../src/check-report.ts
    title: src/check-report.ts, the JSON report's shape
  - id: frontmatter-build-problems
    resource: ../../src/frontmatter/build-problems.ts
    title: src/frontmatter/build-problems.ts, what stops PyYAML building the values
  - id: frontmatter-core-schema
    resource: ../../src/frontmatter/core-schema.ts
    title: src/frontmatter/core-schema.ts, keys and tags by YAML 1.2's core schema
  - id: frontmatter-parse-problems
    resource: ../../src/frontmatter/parse-problems.ts
    title: src/frontmatter/parse-problems.ts, what stops PyYAML loading the block
  - id: frontmatter-shared
    resource: ../../src/frontmatter/shared.ts
    title: src/frontmatter/shared.ts, the frontmatter parse and its alias and anchor checks
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: options-check
    resource: ../../src/options/check.ts
    title: src/options/check.ts, okf check's and okf format's flags and usage
  - id: spec-checks
    resource: ../../src/spec-checks.ts
    title: src/spec-checks.ts, the checks the spec rules call
  - id: spec-rules
    resource: ../../src/spec-rules.ts
    title: src/spec-rules.ts, the rules the spec states
  - id: validate-py
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/skills/okf-generate/scripts/validate.py
    title: Upstream's validate.py, at the pinned commit
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-14T02:49:36Z" }
verified:
  - { by: human:jjloneman, at: 2026-12-14T01:33:40Z }
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
---

# How okf check numbers, ranks and reports its rules

`okf check` (#44) reports problems in a bundle, for a hook or CI, starting with the rules the spec states. [Who owns the spec rules `okf check` runs](spec-rules.md) settled that okf-tools builds them; this record is how they're named, how much each matters, and what the command does with them. v0.3 came out while #44 was planned, and its spec repo ships its own checker, `validate.py`[^validate-py], so the plan moved with it.

## Decision

As of 2026-11-25, from `src/check-engine.ts`[^check-engine] (since [#407], with the file it reads in `src/check-file.ts`[^check-file], the report's shape in `src/check-report.ts`[^check-report], and what stops frontmatter loading in `src/frontmatter/parse-problems.ts`[^frontmatter-parse-problems]), `src/spec-rules.ts`[^spec-rules] (since [#220], with the checks it calls in `src/spec-checks.ts`[^spec-checks]), `src/check.ts`, and `src/options.ts` (since [#200], `src/options/check.ts`[^options-check]):

- **Rules run on a pure engine.** A rule gets one file, read once with the frontmatter parser `okf verify` uses[^check-file], or a whole bundle, and returns lines and messages; the engine adds its code, name, severity, and path. Later rule sets, such as #45's trust rules, add to a list.
- **Each rule takes the code, severity, and wording of upstream's `validate.py`** at the pinned commit, and a kebab-case name beside it, so the two tools report a finding the same way.
  - **Rejected:** okf-tools' own codes. Two checkers that number the same rule differently make a user map one to the other.
- **An error is only what §11.1 of the spec[^okf-spec] makes a conformance failure:** frontmatter that doesn't parse as a YAML mapping (`E002`), a key given twice (`E007`), frontmatter on an `index.md` below the bundle root (`E004`) or on a `log.md` (`E006`), and a `log.md` heading that isn't a real `YYYY-MM-DD` date (`E005`). Everything else is a warning.
  - As of 2026-11-28, an alias whose anchor isn't set before it, below it or nowhere, is an `E002` too (#164): the yaml package parses it without an error, but can't load it[^frontmatter-shared], and PyYAML raises on it, which `validate.py` reports as `E002`. `okf check` puts it on the alias's line, where `validate.py` puts every `E002` on line 1.
  - As of 2026-11-28, an anchor set a second time, such as `title: &t A` above `description: &t B`, is an `E002` too (#169), on the line of its second `&`[^frontmatter-parse-problems]: PyYAML refuses it (tried, PyYAML 6.0.3), which `validate.py` reports as `E002`.
    - **Rejected:** YAML 1.2's reading, which lets an anchor be set again and is how the yaml package reads it. The spec says only that frontmatter is valid YAML, but a record `okf check` passes would then fail upstream's checker, and an anchor set twice is never needed in frontmatter.
    - **Its second `&` is read from the yaml package's tokens** (#186)[^frontmatter-parse-problems]: the block is parsed again into the parser's CST, whose tokens give each `&` that sets an anchor where it starts, so a comment or a quoted string naming the anchor is never taken for it. Which anchor is set twice still comes from the finder in `src/frontmatter/shared.ts`[^frontmatter-shared] the edits share.
      - **Rejected:** searching the text back from the node that sets it again. A block collection's range starts at its first key, after any comment, so a comment naming the anchor, or that key's own anchor of the same name, took the finding (tried on 2026-11-28).
      - **Rejected:** the node's own `srcToken`, kept with `keepSourceTokens`. A node's token holds no anchor, which sits in its parent's tokens, so reading it needs a case for each kind of parent, and the root has none.
      - **Rejected:** a forward search that skips comments. It would still have to skip a quoted string or a block scalar that names the anchor, which the tokens already do.
    - An alias needs none of this: it's one token, so its range starts at its own `*`, and a comment beside it never moves it.
    - As of 2026-12-13, it stays an `E002` once keys and tags follow the core schema (#382): the core schema decides how a scalar resolves, not whether an anchor may be set again, so it doesn't settle this case. Where PyYAML only reads a key or a tag differently, `okf check` follows YAML 1.2, but upstream's checker can't load a record with an anchor set twice at all, so the reasons above still hold.
  - **Keys and tags are read by YAML 1.2's core schema**, as §4 of the spec[^okf-spec] says frontmatter must parse (#382). The values still read as the text written, by the failsafe schema (see [How okf-verify writes and commits records](writes.md)).
    - **A key given twice (`E007`) is judged by each key's tag and canonical value**[^frontmatter-core-schema]: `~` beside `null`, `True` beside `true`, or `0x1` beside `1` repeat a key; `1` beside `"1"`, or `1` beside `1.0`, whose tags differ, don't. An alias key is followed to its node, so `*a` repeats `&a x`, as PyYAML reads it.
      - The parse compares keys this way[^frontmatter-shared], and `okf verify` and the other edits refuse each key `okf check` reports, and also `1` beside `"1"`, which their meaning check would read as one key (see [How okf-verify writes and commits records](writes.md)).
      - **Rejected:** reading `1` and `1.0` as one key, as PyYAML and JavaScript do. YAML 1.2 tells keys apart by their tag, and §4 lets a consumer reject a repeated key, not merge two.
      - A collection key is judged by its tag and content, so `[~]` repeats `[null]`, and a mapping key repeats one with the same pairs in any order; an alias inside one reads as the anchor it names, since the parse has no document to follow it in.
      - **Rejected:** comparing keys as text, as the failsafe schema reads them, which `okf check` did until #382: it flagged `1` beside `"1"`, and missed `~` beside `null`.
    - **A tag the core schema doesn't define, or one that can't read its value, is an `E002`**[^frontmatter-core-schema], on the line of its `!`: `!foo bar`, `!!int abc`, `!!bool yes`, `!!str` on a mapping, or YAML 1.1's `!!binary`, `!!timestamp`, `!!set`, `!!omap` and `!!pairs`. Only `!!str`, `!!null`, `!!bool`, `!!int`, `!!float`, `!!seq`, `!!map` and the non-specific `!` are read. The finding reads `frontmatter doesn't parse as a YAML mapping: <reason> (§4)`, `validate.py`'s `E002` wording, with the tag and the value in the reason; the edits refuse the same tags before any edit.
      - The yaml package's own warnings aren't used: under the core schema it refuses `!!float 1`, which YAML 1.2.2 §10.3.2 reads as a float.
    - **Where `validate.py` reads otherwise, `okf check` follows the spec.** PyYAML reads YAML 1.1, as tried on 2026-12-13 with PyYAML 6.0.3 and `validate.py`'s loader[^validate-py], by the edge-case pass on #382:
      - It repeats a key with `yes` beside `Yes`, `1` beside `true` or `1.0`, `017` beside `15`, `1_000` beside `1000`, or `! 1` beside `1`; `okf check` doesn't.
      - It accepts `!!binary`, `!!timestamp`, `!!set`, `!!omap` and `!!pairs`, and reads `!!bool yes` and `!!null a`; `okf check` reports each as `E002`.
      - On a core tag that can't read its value, such as `!!int abc`, it stops with a Python error rather than an `E002`.
      - It reports a `<<` or `=` key as `E002`, having no constructor for YAML 1.1's merge and value tags, and stops with a Python error on a collection key; `okf check` reads each as YAML 1.2 does.
  - **When frontmatter has more than one problem, `okf check` reports the code `validate.py` does** (#169)[^frontmatter-parse-problems]. PyYAML reads the whole block before it builds a value, so a syntax error, an alias whose anchor isn't set before it, or an anchor set again is reported first, whichever comes first in the text, as an `E002`.
    - A key given twice (`E007`) or a tag the core schema can't read (`E002`) is reported only when nothing else is wrong, in the order PyYAML builds the values (#382)[^frontmatter-build-problems]: a level at a time, each mapping's keys, each checked for a repeat as it's built, before its values, and a nested mapping or list only once every node above it is built. A node tagged `!!map` or `!!seq` waits the same way even when it isn't one, since PyYAML checks its kind only as it builds it.
    - Among the `E002`s, the reason and line can still differ from `validate.py`'s, since the yaml package doesn't always place a syntax error where PyYAML gives up.
    - As of 2026-11-28, `okf verify` and the other edits refuse an anchor set twice before any edit, found by the same finder in `src/frontmatter/shared.ts`[^frontmatter-shared], so they never write a record this rule fails (#177; see [How okf-verify writes and commits records](writes.md)).
  - **Rejected:** a missing `type` and a timestamp without an offset as errors, as #44 first planned. v0.3 makes a file without `type` "not a concept", which consumers skip, and keeps the bundle conformant; upstream warns about both.
- **v0.3's tolerances, as upstream reads them:**
  - a date-only timestamp is valid, the start of that day in UTC, so a date-only `stale_after` passes; a date-only `generated.at` or `verified[].at` is a warning (`W122`), since the two are compared;
  - an unknown `status` is a warning (`W105`);
  - an actor is any `<producer>/<version>` or `<scheme>:<id>`, so `team:` and other schemes pass (`W103` only for neither form).
- **A key the spec doesn't define passes without a finding**, as [Who owns the spec rules `okf check` runs](spec-rules.md) decided, so the `integrity` key okfit writes is never flagged.
  - **Rejected:** upstream's `I203`, which notes every extension key without an `x-` prefix.
- **`W115` goes past `validate.py`:** it checks the links in every `index.md` as well as in concepts' bodies, so a line left behind by a deleted record is reported; upstream checks links only in concepts' bodies.
  - A link resolves from its file's folder, or from the bundle root with a leading `/`, in every bundle, as upstream reads it: v0.2's fallback is for path fields only (§6.2), as [#385] settled, reversing [#46]'s fallback for links (see [Which house rules okf check runs, and how a repo turns them on](house-rules.md)).
  - It reads a link reference definition, `[label]: target`, as well as an inline link (§6.1), and a target in `<…>` that holds a space.
  - A path is case-sensitive on every OS (§6): each name is checked against its folder's listing, so `/A.md` names no file beside `a.md` on macOS and Windows too, as on Linux CI.
- **`superseded_by` is checked as `validate.py` checks it:** `W116` when it resolves to no file, `W119` when it resolves only through v0.2's fallback from the bundle root, and `W123` on a record that isn't `status: deprecated`. `W116` keeps its `license` check on the root `index.md` too.
- **`W108` reports a footnote whose label is no `sources` entry's `id`**, at the first line it's on, a definition counted as a use.
- **v0.3's root `index.md` rules are in:** a bundle with no root `index.md`, or one without `okf_version` (`W125`), a `license` that's neither an SPDX expression nor a file in the bundle (`W116`), and an unquoted `okf_version` (`W117`).
- **The rest of `validate.py` waits:** the other `sources` and path-field rules, and the attested-computation rules, and the `I` findings other than `I201` and `I204`, which #45 brought in with the trust rules (see [How okf check judges whether a sign-off still holds](trust-rules.md)). The gaps in the codes are those rules.
- **It reads every Markdown file git would track in the bundles**, records, `index.md` and `log.md` alike, skipping dot-paths, `okf.exclude`, and symlinks that lead out of the bundle (§3.2).
- **Exit codes:** `1` on an error, or a file it can't read, and under `--strict` on a warning too; otherwise `0`. `--strict` is upstream's flag name.
- **Output:** a line a finding, `path:line: severity code rule: message`, then a summary; `--format json` prints a versioned report; in GitHub Actions, text findings print as workflow annotations too, `info` as a notice, and still as lines, since GitHub shows only so many annotations.
  - Under `--review-file`, each draft's `T001` is also written to that file as JSON, for `okf review-comments` to list in the sign-off comment, and is still annotated and printed as a line, as of [#329], which stopped leaving it out of the annotations when the review threads went; a write that fails fails the run (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).
  - Version 3 added `draft` to `T001`'s finding on a draft signed off before: who signed it off and when, when it was marked as changed and by whom, the recorded reason, and what the branch changed, for the review comment to lay out, as [#203] chose; as of [#329], the sign-off comment lays them out under each draft's row.

## Why

- The spec repo now ships a checker, so a second numbering would be friction with no gain.
- §11.1 and §11.2 say what a consumer must not reject: missing optional fields, unknown types and keys, and broken links. Failing CI on those would block bundles the spec calls conformant.
- `--strict` gives a repo that wants a clean bundle the stricter gate without making it the default.

## Consequences

- When the pin moves, `SPEC_RULES` and the checks it calls in `src/spec-checks.ts` move to that commit's `validate.py` in the same PR, as AGENTS.md's spec watch section says.
- A change to the JSON report's shape bumps `CHECK_SCHEMA_VERSION`[^check-report], and is a breaking change.
  - Version 2 added `sources` to a finding that names cited sources, as `T001` does, for a review comment to link each one to its diff, and as of [#329] the sign-off comment (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).

## Links

- [#200], which split `src/options.ts` by command
- [#44] — the engine and the spec rules, with the comment that aligned them with v0.3.
- [#40] — the trial that settled who owns the rules.
- [#45] — the trust rules, next on the engine.
- [#46] — the house rules, which first settled the v0.2 fallback for links.
- [#164] — an alias before its anchor, reported as `E002`.
- [#169] — an anchor set twice, reported as `E002`, and which of several problems is reported.
- [#203] — `draft` on `T001`'s finding, for the review comment.
- [#329] — annotating every draft under `--review-file` too, once the review threads went.
- [#177] — refusing an anchor set twice before an edit, as `okf check` now reports it.
- [#186] — placing an anchor set twice at its own `&`, not at a comment naming it.
- [#220] — the split of `src/spec-rules.ts`, which moved the checks `SPEC_RULES` calls to `src/spec-checks.ts`.
- [#382] — keys and tags read by YAML 1.2's core schema: `E007` by each key's value, and a tag it can't read as `E002`.
- [#385] — `W115` without the fallback for links, with reference definitions, and case-sensitive.
- [#407] — the split of `src/check-engine.ts`, which moved the file it reads, the report's shape and what stops frontmatter loading to modules of their own.

[^okf-spec]: The OKF v0.3 text okf-tools follows.

[^validate-py]: The checker in the spec repo's `okf-generate` skill, Python and PyYAML.

[^check-engine]: `src/check-engine.ts`, the check engine.

[^check-file]: `src/check-file.ts`, a file read once for every rule.

[^check-report]: `src/check-report.ts`, the JSON report's shape.

[^frontmatter-parse-problems]: `src/frontmatter/parse-problems.ts`, what stops PyYAML loading the block.

[^frontmatter-build-problems]: `src/frontmatter/build-problems.ts`, what stops PyYAML building the values.

[^frontmatter-core-schema]: `src/frontmatter/core-schema.ts`, keys and tags by YAML 1.2's core schema.

[^frontmatter-shared]: `src/frontmatter/shared.ts`, the frontmatter parse and its alias check.

[^spec-rules]: `src/spec-rules.ts`, the rules the spec states.

[^spec-checks]: `src/spec-checks.ts`, the checks the spec rules call, in upstream's wording.

[^options-check]: `src/options/check.ts`, okf check's and okf format's flags and usage.

[#40]: https://github.com/jjloneman/okf-tools/issues/40
[#44]: https://github.com/jjloneman/okf-tools/issues/44
[#45]: https://github.com/jjloneman/okf-tools/issues/45
[#46]: https://github.com/jjloneman/okf-tools/issues/46
[#164]: https://github.com/jjloneman/okf-tools/issues/164
[#169]: https://github.com/jjloneman/okf-tools/issues/169
[#177]: https://github.com/jjloneman/okf-tools/issues/177
[#186]: https://github.com/jjloneman/okf-tools/issues/186
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#203]: https://github.com/jjloneman/okf-tools/issues/203
[#220]: https://github.com/jjloneman/okf-tools/issues/220
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#382]: https://github.com/jjloneman/okf-tools/issues/382
[#385]: https://github.com/jjloneman/okf-tools/issues/385
[#407]: https://github.com/jjloneman/okf-tools/issues/407
