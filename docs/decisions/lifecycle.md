---
type: Decision
title: "How okf deprecate, --stale-in and --revoke write a record's lifecycle"
description: "`okf deprecate` sets `status: deprecated` and a bundle-rooted `superseded_by`, re-stamping `generated`; `okf verify --stale-in` writes `stale_after` as the absolute UTC instant an ISO 8601 duration past the sign-off; and `okf verify --revoke` takes the signer's own sign-off out of named records, setting `stable`, or no `status`, back to `draft`."
tags:
  - commits
  - deprecation
  - encoding
  - frontmatter
  - git
  - okf-deprecate
  - okf-verify
  - paths
  - refusals
  - staleness
  - status
  - timestamps
  - validation
  - verification
sources:
  - id: deprecate
    resource: ../../src/deprecate.ts
    title: src/deprecate.ts, the okf deprecate command
  - id: edit-stamp
    resource: ../../src/edit-stamp.ts
    title: src/edit-stamp.ts, the time an edit is stamped with
  - id: frontmatter-deprecate
    resource: ../../src/frontmatter/deprecate.ts
    title: src/frontmatter/deprecate.ts, the deprecation edit
  - id: frontmatter-draft-status
    resource: ../../src/frontmatter/draft-status.ts
    title: src/frontmatter/draft-status.ts, the edit that sets a record back to draft
  - id: frontmatter-fields
    resource: ../../src/frontmatter/fields.ts
    title: src/frontmatter/fields.ts, writeFields' single-value edits
  - id: frontmatter-revoke
    resource: ../../src/frontmatter/revoke.ts
    title: src/frontmatter/revoke.ts, revokeRecord's edits
  - id: frontmatter-touch
    resource: ../../src/frontmatter/touch.ts
    title: src/frontmatter/touch.ts, touchRecord's re-stamp
  - id: records
    resource: ../../src/records.ts
    title: src/records.ts, the record edits and stale_after from --stale-in
  - id: revoke
    resource: ../../src/revoke.ts
    title: src/revoke.ts, the okf verify --revoke run
  - id: staged-sign-offs
    resource: ../../src/staged-sign-offs.ts
    title: src/staged-sign-offs.ts, the sign-offs git's index still holds
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T19:43:01Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T01:33:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T22:28:46Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
---

# How okf deprecate, --stale-in and --revoke write a record's lifecycle

OKF v0.3 has two lifecycle families: `status` with `superseded_by` (§5.4), and `stale_after` (§5.5). As of 2026-11-25 nothing in okf-tools set either, so retiring a record or giving a sign-off a review date meant a hand edit. `okf deprecate` and `okf verify --stale-in` write them with the same position-based edits and refusals as `okf verify` and `okf touch`.

## Decision

- **`okf deprecate <record>... --by <producer>`**[^deprecate] sets `status: deprecated`, whatever the status was, adding `status` at the end of the frontmatter when there's none.
- **It re-stamps `generated`**[^frontmatter-deprecate][^frontmatter-touch] as `okf touch` does, so a signed-off record shows as changed until it's signed off again: a deprecation changes what the record tells its readers, a meaningful change, which OKF v0.3 §5.2 says moves `generated.at`, unlike a trivial edit ([#387]).
  - In the second of a sign-off, the stamp takes milliseconds later than it, as `okf touch`'s does, as of 2026-12-15 ([#474]), so that sign-off never covers the deprecation.[^edit-stamp]
  - **Rejected:** leaving `generated` alone, which would let a sign-off, and the human-reviewed tier §5.3 gives it, cover a deprecation no one reviewed.
  - `--by` is required and must be an actor, as for `okf touch` (see [How okf new and okf touch stamp generated](new-and-touch.md)).
  - `okf verify` promotes only a `draft` to `stable`, so signing a deprecated record off keeps it deprecated.
- **`--superseded-by <record>` sets `superseded_by`**, after `status`, to the replacement's path from the bundle root with a leading `/`, the form the spec's own example uses, percent-encoded where §6 says, such as `/new%20dir/b.md` ([#385]).
  - **Rejected:** a path relative to each record's folder, which differs for each record deprecated in one run and changes meaning if a record moves.
  - The replacement must be a record in the same bundle as every record it replaces, and not one of them.
  - **Rejected:** writing any path or URI as given, which v0.3 allows, since a typo would leave a dangling path; a URI can still be written by hand.
  - Without the flag, any `superseded_by` is left as it is. **Rejected:** clearing it, which would drop a replacement someone named on purpose.
- **`okf verify --stale-in <duration>`**[^records] writes `stale_after`, after `verified`, that long after the sign-off's `at`, in UTC to the second, replacing any it has; without the flag, `stale_after` is left as it is, as the issue asks.
  - The duration is ISO 8601, such as `P90D` or `P6M`, read and added by luxon in the calendar, so a month from January 31 is February 28. It must be longer than nothing and have no negative part.
  - **Rejected:** a shorthand such as `90d`, which would be one more grammar to define and document.
  - **Rejected:** an absolute `--stale-after <date>`, since the issue asks for a time from the sign-off.
  - It applies to the interactive mode too, and a re-run after a rejected commit still recognizes a sign-off with its `stale_after` as one, and commits it as it is.
- **Both edit through `writeFields`**[^frontmatter-fields], which overwrites a field that holds one value, keeping its quotes, or adds it on a line of its own, and refuses whatever `verifyRecord` refuses, a field that isn't a single value, and a result that means more than the fields written.
- **Neither adds or changes `verified` on its own account, and `okf deprecate` never commits**, writing nothing when any record refuses.
- **`okf verify --revoke <record>...`**[^revoke] takes the signer's own sign-off back, as [#212] asks: as of 2026-12-13, every current `verified` event whose `by` is `okf.verifiedBy`, or `--by`, comes out, and a `stable` record goes back to `draft`, as `okf touch --draft` sets it, unless another signer's sign-off is still current; any other status stays.
  - A record with no `status`, or a null or empty one, gets `status: draft` too, as of 2026-12-16 ([#491]), since OKF reads each as `stable` (§5.4, §11.2), through the edit `okf touch --draft` uses.[^frontmatter-draft-status] Before, it stayed `stable` with no sign-off, and nothing listed it as waiting for one.
  - A `stable` record stays `stable` while any other event is current, history included, as OKF v0.3 §5.3 counts them, a date ahead of the clock included, which `T004` flags instead. **Rejected:** always setting `draft`, as [#212] first asked, which `okf check`'s `T002` would then flag as a draft with a current sign-off, and which `okf verify` would set `stable` again.
  - Every current event of the signer's comes out, not only the latest, and so does one with no `at`, or one that can't be read, since it could read as current; with no readable `generated.at`, every event of theirs is current, so all come out. **Rejected:** only the event a record's state is judged by, which would leave an older current one that still reads as a sign-off.
  - The signer's events older than `generated.at` stay, as §5.3's history ("Earlier events stay in the file as history"), since they say what was signed off before the change, following the owner's choice in [#386]. **Rejected:** taking out every event of the signer's, as before [#386], which erases that history.
    - A record holding only the signer's history is skipped, as `no current sign-off by <signer>; earlier ones stay as history`, so a re-run never reports it as a revocation left on disk.[^staged-sign-offs]
  - Another signer's event is never touched; `--by` only names whose sign-off comes out.
  - When no entry is left, the whole `verified` field goes, with the indented comment lines the parser reads as trailing it; a comment at the start of its line belongs to the next field, and stays. **Rejected:** leaving `verified: []`, which means no more than no field, and which a lone entry never had.
  - A record with no entry of the signer's is reported and left alone, and a run with nothing to revoke exits `2`, as a sign-off with nothing to verify does.
  - It edits through `revokeRecord`[^frontmatter-revoke], under `verifyRecord`'s refusals and layout allowlist, and refuses a result that doesn't mean the original without those entries. A `stable` status with an anchor, an alias or a tag is refused too, since setting it back could change another field, and so is a null or empty `status` that can't be written over: one with an anchor or a tag, an empty block of text, or a bare `? status`.
  - `generated` and `stale_after` stay as they are. **Rejected:** re-stamping `generated`, since a revocation changes no text anyone reviewed; and taking `stale_after` out, which another signer's sign-off may still date.
  - It needs `--yes` and record paths. **Rejected:** a revoke checklist in the interactive mode, which would mix taking sign-offs back into the prompts for making them, for a rare step that's always about records the person can name; and `--changed`, since a changed record is one that needs a sign-off, not one to take back.
  - It commits just those files through the same git checks as a sign-off, after checking none changed on disk since it was read, or with `--no-commit` leaves committing to the person.
  - Whether `HEAD` holds the signer's sign-off is read by meaning, from its frontmatter, not by comparing bytes, so a hook's reformat, line-ending conversion or a body edit can't change the answer; `HEAD`'s copies of the changed records are read in one `git cat-file --batch`.
  - After a rejected commit, a re-run commits a record whose sign-off `HEAD` holds and the disk doesn't, even in a layout the edit refuses, so one taken out by hand is committed too, warning when it has other changes, as a sign-off's re-run does. **Rejected:** only when `HEAD`'s copy revokes to exactly the disk's, which those changes would make it miss.
  - A revocation of a sign-off `HEAD` doesn't hold, since it was never committed, is written but left out of the commit, which git would refuse as empty, or which would commit a new record as a revocation.
  - A record the run doesn't commit, under `--no-commit` or as above, whose copy in git's index differs from `HEAD`'s and still holds the signer's sign-off, is staged again from the disk when that copy, with the sign-off taken out, reads as the disk's, so staging stages only the revocation; otherwise it's named, with `git add` and `git restore --staged`, as [#264] asks[^staged-sign-offs]. Without this, a plain `git commit` would take the sign-off just revoked.
    - The index's copy is read at stage 0, with `HEAD`'s, in one `git cat-file --batch`; a copy equal to `HEAD`'s is left alone, so a record no one staged never is, even under `--no-commit`.
    - A record a re-run skips, since the disk no longer holds the sign-off, counts too, so the same command stages a revocation a failed `git add` left; each record is staged by its own `git add`, after the write, even when the commit failed, and one git won't stage fails the run.
    - Under `core.autocrlf`, an index copy that differs from the disk's only in line endings is named rather than staged, and so is a record whose file mode changed since it was staged, which `git add` would stage too; when `git diff-files` can't compare the modes, every such record is named.
    - A path with a line break is left alone, since `git cat-file --batch` can't name it, so a revocation that worked before still does.
    - **Rejected:** only warning, which leaves the sign-off one plain `git commit` away for the common case of a `git add` right after a `--no-commit` sign-off.
    - **Rejected:** always staging the disk's copy, which would also stage changes the person never staged.
    - **Rejected:** `git restore --staged`, which would also drop other staged changes to the record.
  - `revokeRecord` isn't exported from the library. **Rejected:** exporting it beside `signOffRecord`, which adds to the public API before anyone needs it.

## Why

- v0.3 retires a record by keeping it deprecated rather than deleting it, so links keep working, and asks producers to write `stale_after` as an absolute instant rather than a relative TTL; these commands write exactly that.
- Re-stamping on deprecation follows the rule the spec gives for agent rewrites: a human review covers only the text the human read.
- Reusing the editor means a deprecated or dated record reads the same to every other command, and inherits their refusals.
- Before `--revoke`, a sign-off made by mistake could only be taken back by a hand edit, which none of the edits' refusals or layout checks guard; split out of [#63], one of the ideas seen in other OKF tools.

## Links

- [#55] — adding `okf deprecate` and `--stale-in`.
- [#63] — the ideas seen in other OKF tools, which `--revoke` was split out of.
- [#212] — adding `okf verify --revoke`.
- [#264] — staging the revocation of a sign-off git's index still holds.
- [#386] — keeping the signer's earlier sign-offs as history when revoking.
- [#387] — grounding the deprecation's re-stamp in OKF v0.3 §5.2, beside a trivial edit, which keeps `generated`.
- [#474] — stamping a deprecation later than a sign-off made in the same second.
- [#491] — drafting a record with no `status` when its sign-off is taken back.
- [OKF v0.3 §5.4 and §5.5](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#54-lifecycle-status-and-superseded_by)
- [How okf new and okf touch stamp generated](new-and-touch.md)
- [How okf-verify writes and commits records](writes.md)
- [#385] — `superseded_by` percent-encoded.

[^deprecate]: `src/deprecate.ts`, the `okf deprecate` command.

[^edit-stamp]: `src/edit-stamp.ts`, the time an edit is stamped with.

[^frontmatter-deprecate]: `src/frontmatter/deprecate.ts`, the deprecation edit.

[^frontmatter-draft-status]: `src/frontmatter/draft-status.ts`, the edit that sets a record back to `draft`.

[^records]: `src/records.ts`, the record edits and `stale_after` from `--stale-in`.

[^frontmatter-touch]: `src/frontmatter/touch.ts`, `touchRecord`'s re-stamp.

[^frontmatter-fields]: `src/frontmatter/fields.ts`, `writeFields`' single-value edits.

[^revoke]: `src/revoke.ts`, the `okf verify --revoke` run.

[^frontmatter-revoke]: `src/frontmatter/revoke.ts`, `revokeRecord`'s edits.

[^staged-sign-offs]: `src/staged-sign-offs.ts`, the sign-offs git's index still holds.

[#55]: https://github.com/jjloneman/okf-tools/issues/55
[#63]: https://github.com/jjloneman/okf-tools/issues/63
[#212]: https://github.com/jjloneman/okf-tools/issues/212
[#264]: https://github.com/jjloneman/okf-tools/issues/264
[#385]: https://github.com/jjloneman/okf-tools/issues/385
[#386]: https://github.com/jjloneman/okf-tools/issues/386
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#474]: https://github.com/jjloneman/okf-tools/issues/474
[#491]: https://github.com/jjloneman/okf-tools/issues/491
