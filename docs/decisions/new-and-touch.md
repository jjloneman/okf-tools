---
type: Decision
title: "How okf new and okf touch stamp generated"
description: "`okf new` writes a draft record's frontmatter and syncs its index, and `okf touch` re-stamps `generated` in place, both from the clock with no flag for the time; neither adds `verified` or commits, and each writes nothing when any part refuses; a change to `tags` alone, or to the order of `sources` or of the top-level keys alone, or a trivial edit such as a link repair, isn't re-stamped."
tags:
  - agents
  - generated
  - index
  - okf-new
  - okf-touch
  - refusals
  - status
  - tags
  - timestamps
  - verification
sources:
  - id: edit-stamp
    resource: ../../src/edit-stamp.ts
    title: src/edit-stamp.ts, the time an edit is stamped with
  - id: frontmatter-draft-status
    resource: ../../src/frontmatter/draft-status.ts
    title: src/frontmatter/draft-status.ts, the edit that sets a record back to draft
  - id: frontmatter-fields
    resource: ../../src/frontmatter/fields.ts
    title: src/frontmatter/fields.ts, which writes and takes out top-level fields
  - id: frontmatter-scaffold
    resource: ../../src/frontmatter/scaffold.ts
    title: src/frontmatter/scaffold.ts, a new draft record's frontmatter
  - id: frontmatter-sign-off
    resource: ../../src/frontmatter/sign-off.ts
    title: src/frontmatter/sign-off.ts, the sign-off that takes out the reason
  - id: frontmatter-touch
    resource: ../../src/frontmatter/touch.ts
    title: src/frontmatter/touch.ts, the re-stamp edit
  - id: generated-fields
    resource: ../../src/frontmatter/generated-fields.ts
    title: src/frontmatter/generated-fields.ts, the edits and lines that write generated
  - id: new-record
    resource: ../../src/new-record.ts
    title: src/new-record.ts, the okf new command
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: options-touch
    resource: ../../src/options/touch.ts
    title: src/options/touch.ts, okf touch's options and usage
  - id: records
    resource: ../../src/records.ts
    title: src/records.ts, the sign-off edits
  - id: touch
    resource: ../../src/touch.ts
    title: src/touch.ts, the okf touch command
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-18T09:10:54Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T17:10:21Z" }
  - { by: "human:jjloneman", at: "2026-12-15T22:28:46Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:45:57Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:22:30Z" }
---

# How okf new and okf touch stamp generated

Agents typed `generated.at` by hand and got it wrong, and a time later than a sign-off makes a signed-off record look changed. As of 2026-11-25, OKF v0.3 reads `generated.at` as a record's last meaningful change, so it has to be right. `okf new` and `okf touch` take it from the clock instead.

## Decision

- **`okf new <record> --type <type> --by <producer>`**[^frontmatter-scaffold] writes a record holding only frontmatter: `type`, then `title`, `description`, and `tags` when given, `status: draft`, and `generated: { by, at }`.
  - As of 2026-12-18, `generated` is laid out as `okf.style` asks, as a new `verified` event is ([#503]; see [How okf-verify writes and commits records](writes.md)): `block` writes `generated:` with `by:` and `at:` on lines of their own, `inline` one line, and `match`, the default, one line unless that line would pass 80 columns, then a block mapping.[^generated-fields]
    - `okf mv`'s stub and `okf deprecate` follow it too, since both write through the same code, and so does the merge driver's re-stamp, under `match`, since it reads no config.
    - **Rejected:** an inline `generated` in every style, as before, which Prettier wraps over several lines for a long `--by`, such as a 99-column line, and which then read differently from a record's block `verified` events under `block`.
  - Tags are a block list, sorted, each once, as [How a record's tags are laid out](tags-layout.md) recommends.
  - The body is left to the writer, out of scope by the issue.
  - It never overwrites anything at the path, a broken symlink included, and never makes folders.
- **`okf new` then syncs the `index.md` that lists the record**[^new-record], as `okf index` syncs it, so the record's line is written the way every other line is.
  - It plans both files before writing either, so an index it can't sync writes nothing, and a failed index write removes the record again.
  - **Rejected:** writing the record and leaving a failed index for `okf index`, which would leave a half-done change for a broken record elsewhere in the bundle.
  - **Rejected:** adding only the new line, which would need a second way of placing a line beside `okf index`'s.
- **`okf touch <record>... --by <producer>`**[^frontmatter-touch] re-stamps `generated.by` and `generated.at` in place, with the same position-based edits and refusals as `okf verify`, adding either key, or `generated` after `status`, when missing.
  - An existing `generated` keeps its layout; a missing, null or empty one is written as `okf.style` asks, as `okf new` writes it, on the lines after its key when it's a block mapping.[^generated-fields]
  - `--draft` sets a `stable` record back to `status: draft`, only when asked, as the issue says; any other status is kept.
    - **A record with no `status` gets `status: draft` too**, as of 2026-12-16 ([#491]), and so does one whose `status` is null or empty, since OKF reads each as `stable` (§5.4, §11.2)[^okf-spec].[^frontmatter-draft-status] Before, the record was re-stamped and stayed `stable`, so nothing listed it as waiting for a sign-off.
    - The new line goes right before `generated`, or before `verified` with no `generated`, so `okf merge-driver` masks it with the stamps beside it.
    - It refuses a record it can't write that line in safely, such as frontmatter in braces, or a `status` with an anchor, an alias or a tag. **Rejected:** re-stamping it anyway, which leaves the record `stable` under a sign-off that no longer covers it.
  - It writes nothing when any named record refuses.[^touch]
  - **The time is the clock's whole second, or, when a `verified` event falls in that second, a time in milliseconds later than the event**, as of 2026-12-15 ([#474]): the clock's, or 1 millisecond past the latest such event when that's later.[^edit-stamp] §5.3 counts a sign-off at or after `generated.at` as current[^okf-spec], so an edit stamped in the second of a sign-off still read as `human-reviewed`, though the person never saw the new text.
    - Any actor's event counts, history included, compared as instants, so one in another zone counts too. Each record in a run gets its own time.
    - A sign-off made right after, in the same second, counts at once, since `okf verify` then writes `generated.at`'s milliseconds (see [How okf-verify writes and commits records](writes.md)).
    - A `verified` time in a later second is ahead of the clock, and never moves the stamp. `okf check` warns of it (`T004`) until the clock passes it; from then on it reads as covering the edit, so correct a time `T004` names before then.
    - **Rejected:** the next whole second, which is ahead of the clock, so until it passes `okf check` warns (`T003`) and `okf verify` refuses the record.
    - **Rejected:** waiting for the next second, which holds each such run up for as long as a second and gains nothing over milliseconds.
    - **Rejected:** milliseconds on every stamp, which changes how every record reads for a case that needs two commands in one second.
    - The merge driver still stamps the whole second, as [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md) says.
- **`x-okf-restamp-reason` says why a record was re-stamped**, as [#161] asked, for a re-stamp whose text didn't change, which no cited source the branch changed explains: the re-stamp writes `x-okf-restamp-reason: <why>` at the end of the frontmatter, taking out any old one's line first, and `okf check`'s `T001` quotes it (see [How okf check judges whether a sign-off still holds](trust-rules.md)).[^frontmatter-touch] As of [#366], only the merge driver writes one, for a record whose only conflict was its stamps (see [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md)).
  - The key is an `x-` key, which the spec leaves to producers, since the spec defines no field for it, so no other OKF tool reads it.
  - `okf verify` takes it out on sign-off, with its whole line, so an old reason never outlives the review it was written for.[^records] The library exports that sign-off as `signOffRecord` (see [What the library accepts, and how it refuses](library.md)).[^frontmatter-sign-off] It refuses a record where it can't take the line out alone, such as a reason in a flow mapping, as it refuses any other layout it can't edit safely.[^frontmatter-fields]
  - `okf touch` and `okf deprecate` take out any reason an earlier re-stamp wrote, since a reason explains only the stamp it came with.
  - **Removed, in [#366]:** `okf touch --reason "<why>"`, which wrote one by hand, chiefly to say a record still held after a file it cites changed. Re-stamping that record goes against OKF v0.3 §5.2[^okf-spec], where `generated.at` is "the time of the last meaningful change to the content" and a person "can confirm facts again without a new generation", so `okf verify` signs it off again instead, and `okf touch` refuses `--reason` with a usage error that says so.[^options-touch]
  - **Rejected:** writing it after `generated`, which it explains. The `key-order` house rule puts a key it doesn't list after every one it does, so a repo that lists `verified` would get a finding after every re-stamp with a reason.
  - **Rejected:** the re-stamp's commit message, read from the record's last stamp commit. An uncommitted re-stamp has no commit yet, so `okf check`, a pre-commit hook and okf-check's comment on the pull request couldn't show it, and a squash merge folds it into the pull request's message.
  - **Rejected:** keeping a reason through later re-stamps until a sign-off. A later re-stamp is for a later change, which the old reason may not explain, and a reviewer would read it as this stamp's.
- **Neither takes a time**: there is no `--at`, since a typed time is the mistake they exist to stop.
- **Neither adds or changes `verified`, and neither commits**, since signing off stays the person's call (see [Who verifies a record](who-verifies.md)).
- **`--by` is required and must be an actor**, as `okf.verifiedBy` must; it names the producer, so it never falls back to `okf.verifiedBy`.
  - `--help` names both forms, as of 2026-12-15 ([#474]): `<producer>/<version>` for a tool or an agent, and `human:<id>` for a person, since §7 says producers "MUST use `human:` for content that a person wrote or confirmed"[^okf-spec].[^options-touch]
- **The agent rules point at both commands** in place of telling an agent to stamp `generated` itself.
- **A change to `tags` alone isn't re-stamped:** the agent rules and the `okf-record` skill say to skip `okf touch` for it, keeping `generated` and `status`, so a signed-off record stays signed off.
  - Any other change in the same edit, to the body or another field, is re-stamped as before, apart from a reorder of `sources` or of the top-level keys, or a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change, an entry that follows a module split, a re-pinned GitHub permalink, or `stale_after`.
  - `title` and `description` aren't exempt, since they summarize what the record says; as of [#490], `okf check`'s `T006` fails a change to either that isn't re-stamped.
  - In a tag audit, the record skill proposes every retag in one table first, so the person sees each change before it's written; a retag made in other work is shown only in its diff.
  - **Rejected:** re-stamping every edit, tags included, which sent each retagged record back for sign-off, so a bundle-wide tag audit queued every record it touched.
- **A change to the order of `sources` alone isn't re-stamped either** (#150, #155): the agent rules and the `okf-record` skill name it beside `tags`, alone or with a `tags` change in the same edit, since a footnote cites its source by `id`, so the order changes no claim. `okf format` sorts `sources` under the `sources-sorted` house rule without re-stamping, per [What okf check --fix fixes, and how it writes](fixes.md).
  - Adding, removing, or editing an entry is re-stamped as before, since it changes what the record rests on, other than to follow a rename or a split, as below.
- **A change to the order of the top-level keys alone isn't re-stamped either** (#157): the agent rules and the `okf-record` skill name it beside `tags` and the order of `sources`, since a key means the same wherever it sits. `okf format` orders the keys under the `key-order` house rule without re-stamping, per [What okf check --fix fixes, and how it writes](fixes.md).
  - As of 2026-11-28, `okf check` and `okf status` already kept a signed-off record signed off after a key reorder alone; only the rules were silent on it.
  - **Rejected:** saying that any change `okf format` alone makes keeps `generated`. It would cover a later fix too, but an agent can't tell a format-only change from a hand edit in a diff, while each exception named here can be checked from it.
- **A path in `sources` that follows its file's rename with no change isn't re-stamped either** ([#242]): the agent rules and the `okf-record` skill name it beside the reorders, since the file at the new path holds what the record last saw at the old one. `okf format` writes it when `okf check` reports `T008` with the new path, per [What okf check --fix fixes, and how it writes](fixes.md), with the old path where its entry's `title` names it whole, as of 2026-12-09 ([#265]), and `T007` skips the new path, per [How okf check judges whether a sign-off still holds](trust-rules.md).
  - A path that follows a JavaScript or TypeScript module moved with no change but where its imports come from isn't re-stamped either, as of 2026-12-09 ([#263]): `okf check` follows it only when the module, with its named imports taken out, is the old one, every import naming the same file, so it says what it said, per [How okf check judges whether a sign-off still holds](trust-rules.md).
  - A rename with any other change is re-stamped as before, since the file no longer says what the record was checked against.
- **An entry in `sources` that follows a module split isn't re-stamped either** ([#428]), whether it's added or an entry is repointed in its `resource` and `title`, when the split only moved declarations: the module it names holds only code the record was already checked against, which `okf check` judges, per [How okf check judges whether a sign-off still holds](trust-rules.md), so once `T007` no longer notes the record's modules, an agent knows its own call held.
  - `okf format` doesn't write it, since which module a claim rests on is the person's call; `T007` and `T008` name the modules the code went to.
  - Its footnote may follow it, as of 2026-12-15 ([#436]): a label moved to the new entry by every claim that used it, its definition with it, or the path alone rewritten in a definition, is link repair, as `T006` judges it, after a split or a rename. Any other word changed in a definition, or one claim of several moved, is still re-stamped.
- **A record whose cited file changed isn't re-stamped for that** ([#366]): its text is as it was, so its `generated.at` stays, and the agent rules, the `okf-record` skill and `okf touch --help` say to check it still holds and leave it for `okf verify` to sign off again, or to edit it and re-stamp it when it no longer holds (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - **Rejected:** re-stamping it to say it still holds, as the rules said before [#366]. It sent a signed-off record back to draft with no change to read, and dated a content change that never happened.
- **A trivial edit isn't re-stamped either** ([#387]): formatting or whitespace, a link or path field repaired to follow the file it names, or a link added around text already there, as `okf mv` and `okf format` make one. OKF v0.3 §5.2 says "a trivial edit (format, whitespace, link repair) does not change `generated.at`", so the agent rules and the `okf-record` skill name it beside the other exceptions, and `okf check`'s `T006` judges it, as [How okf check judges whether a sign-off still holds](trust-rules.md) says, so an agent can check its own call.
  - **Rejected:** re-stamping a link-only edit, as the rules said before [#387], which sent a signed-off record back for sign-off over a link, against §5.2.
  - **A source's GitHub permalink re-pinned to another commit** is named beside it, as of [#490], when only the commit changes in its `resource`, to the same file and anchor, per [Which OKF spec okf-tools follows](spec-pin.md).
- **A change to `stale_after` isn't re-stamped either**, as of [#490]: `okf verify --stale-in` writes it without a re-stamp, and it dates the next review rather than says anything, since §5.2 says "Only `stale_after` (§5.5) decides freshness"[^okf-spec].
- **`T006` passes each exception listed here and fails any other change to a signed-off record**, its body or its frontmatter, as of [#490], per [How okf check judges whether a sign-off still holds](trust-rules.md). A test runs the gate over the list the guidance quotes, so the two can't drift apart.

## Why

- A stamp from the clock is right every time, which a typed one isn't, and it matches what v0.3 means by `generated.at`.
- Reusing the editor and the index sync means a scaffolded or re-stamped record reads the same to every other command, and inherits their refusals.
- Tags help a reader find a record, while a sign-off confirms what the record says against its sources, which a tag can't change.
  - As of 2026-11-25, upstream's okf-generate skill re-stamps `generated.at` only for a change in meaning, and keeps it for a move, which changes how a record is found but not what it says; a retag is the same kind of change.
  - The CLI needed no change for it: a sign-off is judged by `generated.at`, and `okf check`'s `T006` gate, which as of [#490] compares the frontmatter too, exempts `tags`.
- A reason in the frontmatter is there before any commit, so `okf check`, a pre-commit hook and the sign-off comment on the pull request, as of [#329], can quote it, and taking it out on sign-off means a reason is only ever read beside the stamp it explains.
- All-or-nothing writes match `okf verify`'s (see [How okf-verify writes and commits records](writes.md)).

## Links

- [Issue #54][#54]
- [Issue #66][#66], where the tags exception was decided
- [Issue #150][#150], where the `sources` sort was decided, and [issue #155][#155], which named its exception in the guidance
- [Issue #157][#157], which named the key-order exception
- [Issue #161][#161], where `okf touch --reason` and its `x-` key were decided
- [#366], which removed `okf touch --reason` and stopped re-stamping a record for a cited file's change
- [#242], which named the exception for a `sources` path that follows its file's rename
- [#263], which widened it to a module moved with only its imports changed
- [#265], which widened it to the same path in the entry's `title`
- [#387], which named the exception for a trivial edit, per OKF v0.3 §5.2
- [#428], which named the exception for an entry that follows a module split
- [#436], which let a footnote follow such an entry, or a renamed file's
- [#474], which stamps an edit later than a sign-off made in the same second, and named `human:<id>` in `--by`'s help
- [#490], which had `T006` hold these exceptions to the frontmatter, and named the ones for `stale_after` and a re-pinned permalink
- [#491], which had `okf touch --draft` draft a record with no `status`
- [#503], which lays out a new `generated` as `okf.style` asks
- [#329], which moved the quoted reason from a review thread for each draft to the sign-off comment
- [What okf check --fix fixes, and how it writes](fixes.md)
- [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md)
- [How a record's tags are laid out](tags-layout.md)
- [What the library accepts, and how it refuses](library.md)
- [How okf index keeps an index.md in step with its records](index-sync.md)
- [How okf-verify writes and commits records](writes.md)
- [Who verifies a record](who-verifies.md)

[^frontmatter-scaffold]: `src/frontmatter/scaffold.ts`, a new draft record's frontmatter.

[^new-record]: `src/new-record.ts`, the `okf new` command.

[^frontmatter-touch]: `src/frontmatter/touch.ts`, the re-stamp edit.

[^generated-fields]: `src/frontmatter/generated-fields.ts`, the edits and lines that write `generated`, laid out as `okf.style` asks.

[^frontmatter-draft-status]: `src/frontmatter/draft-status.ts`, the edit that sets a record back to `draft`.

[^touch]: `src/touch.ts`, the `okf touch` command.

[^edit-stamp]: `src/edit-stamp.ts`, the time an edit is stamped with.

[^frontmatter-sign-off]: `src/frontmatter/sign-off.ts`, the sign-off that takes out the reason.

[^records]: `src/records.ts`, the sign-off edits.

[^frontmatter-fields]: `src/frontmatter/fields.ts`, which writes and takes out top-level fields.

[^okf-spec]: The OKF v0.3 text okf-tools follows.

[^options-touch]: `src/options/touch.ts`, `okf touch`'s options and usage.

[#54]: https://github.com/jjloneman/okf-tools/issues/54
[#66]: https://github.com/jjloneman/okf-tools/issues/66
[#150]: https://github.com/jjloneman/okf-tools/issues/150
[#155]: https://github.com/jjloneman/okf-tools/issues/155
[#157]: https://github.com/jjloneman/okf-tools/issues/157
[#161]: https://github.com/jjloneman/okf-tools/issues/161
[#242]: https://github.com/jjloneman/okf-tools/issues/242
[#263]: https://github.com/jjloneman/okf-tools/issues/263
[#265]: https://github.com/jjloneman/okf-tools/issues/265
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#366]: https://github.com/jjloneman/okf-tools/issues/366
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#428]: https://github.com/jjloneman/okf-tools/issues/428
[#436]: https://github.com/jjloneman/okf-tools/issues/436
[#474]: https://github.com/jjloneman/okf-tools/issues/474
[#490]: https://github.com/jjloneman/okf-tools/issues/490
[#491]: https://github.com/jjloneman/okf-tools/issues/491
[#503]: https://github.com/jjloneman/okf-tools/issues/503
