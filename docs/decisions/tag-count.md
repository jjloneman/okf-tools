---
type: Decision
title: "How many tags a record should have"
description: "Aim for 5 to 10 tags on a record, 10 at most, led by the words a reader would search for that the record doesn't use; the spec sets no number, `tags-count` defaults to this range, and the `recommended-tags` preset fails a record outside it."
tags:
  - agents
  - checks
  - guidance
  - keywords
  - okf-check
  - search
  - tags
  - validation
sources:
  - id: house-rules-config
    resource: ../../src/house-rules-config.ts
    title: src/house-rules-config.ts, which holds tags-count's default
  - id: house-rules-preset
    resource: ../../src/house-rules-preset.ts
    title: src/house-rules-preset.ts, the presets
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: tag-rules
    resource: ../../src/tag-rules.ts
    title: src/tag-rules.ts, how an agent chooses a record's tags
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-17T06:22:18Z" }
verified: { by: "human:jjloneman", at: "2026-12-18T21:22:54Z" }
---

# How many tags a record should have

Agents look for records mostly with `grep`, the owner's reason for wanting tags on in every repo of theirs. `grep` finds only the words a record holds, and a tag puts in a word the text left out. [#66] chose 5 to 10 for the guidance and for `tags-count`'s default, and no record says why those numbers. [#499] adds a preset that fails a record outside them, so this record says why.

## Decision

As of 2026-12-17:

- **Aim for 5 to 10 tags, and never more than 10.**
- **Spend them first on words a reader would search for that the record doesn't use**, such as a synonym or the name of the problem. `grep` already finds the words the text does use.
- **The number is okf-tools' own.** OKF v0.3 §4.1 makes `tags` optional, "a YAML list of short strings for cross-cutting categories", and says nothing of how many[^okf-spec].
- **Three places hold the range, and say the same:** the tag rules `okf guide` and the okf-record skill print[^tag-rules], `tags-count`'s default when a repo turns it on with no options[^house-rules-config], and the `recommended-tags` preset[^house-rules-preset].
- **`recommended-tags` is `recommended` plus `tags-required`, `tags-kebab-case` and `tags-count`**, each at `error`, for a repo that wants every record tagged (see [Which house rules okf check runs, and how a repo turns them on](house-rules.md)).
  - **Rejected:** `tags-vocabulary` in the preset. It needs the repo's own list, and is refused without one, so a repo adds it on top.
  - **Rejected:** the three rules in `recommended` itself. No fix can choose a tag, so a repo already on it would fail with no command to clear it.
  - **Rejected:** no preset, with the rules named in each repo. Every repo would copy the same three settings, and each would have to be edited when the set changes.
- **Rejected:** a wider range, such as 3 to 17. It fits this repo's records as they were on 2026-12-17, so no record would need a new list, and for the same reason it checks little.
- **Rejected:** a top of 12. It would have spared five of this repo's records, each one tag over, and left the rule looser than what `okf guide` asks for.
- **Rejected:** no upper limit. A list could then grow into every word the record touches, at the cost below.

## Why

- **Below 5, a record tends to hold its topic and no synonyms**, so a search by another word for the same thing misses it.
- **Above 10, each extra tag makes more searches return a record that isn't about the term.** A list that long also repeats broad tags and words the text already says.
- **10 has been enough in practice.** A tag audit of another bundle's 22 records, by hand, found 8 to 10 tags enough, about 9 on average, and none that needed more than 10 ([#66]'s field notes).
- **Most tags repeat the text, so a longer list adds little.** Measured on 2026-12-17 over the decision and reference records of the owner's four code repos, 158 in all:
  - 420 of 1,575 tags, 27%, appear nowhere else in their record;
  - the median record has 8, 8, 11 or 15 tags, by repo, and the longest lists have 17, 19, 34 and 26;
  - in this repo alone, before its records were retagged, it's 128 of 446 tags, 29%, over 51 records, with a median of 8 and from 3 to 17 tags.
- **How it was measured:** a tag counts as appearing when the body, or the frontmatter outside `tags`, holds it as written or with each `-` read as a space, ignoring case. A short tag such as `ci` also matches inside a longer word, as it does for `grep`, so the true share is a little higher.

## Limits

- **The range is a judgment.** Nobody has measured how tags change what a search finds, only how many of them repeat the text.
- The 27% says most tags repeat their record, not that those tags are useless: one can still group records under a shared name, as `okf tags` lists them.

## Consequences

- This repo turns the three rules on, and 13 of its records were retagged for it: 11 had 11 to 17 tags, and 2 had 3 or 4. A change to `tags` alone keeps a record's sign-off (see [How okf new and okf touch stamp generated](new-and-touch.md)).
- A repo that adopts the preset retags the records it reports, by hand or, for those outside the count, with the okf-record skill's tag audit.
- A repo whose records need another range sets `tags-count`'s `min` and `max` on top, which win over the guide's numbers[^tag-rules].

## Links

- [#66] — the 5 to 10 guidance, `tags-count` and the tag audit.
- [#499] — the `recommended-tags` preset, and this record.
- [How a record's tags are laid out](tags-layout.md)
- [Which house rules okf check runs, and how a repo turns them on](house-rules.md)

[^house-rules-config]: `src/house-rules-config.ts`, whose `DEFAULT_TAG_COUNT` is 5 and 10.

[^house-rules-preset]: `src/house-rules-preset.ts`, the `recommended` and `recommended-tags` presets.

[^okf-spec]: The OKF v0.3 text okf-tools follows.

[^tag-rules]: `src/tag-rules.ts`, how an agent chooses a record's tags.

[#66]: https://github.com/jjloneman/okf-tools/issues/66
[#499]: https://github.com/jjloneman/okf-tools/issues/499
