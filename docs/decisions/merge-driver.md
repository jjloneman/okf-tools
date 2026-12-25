---
type: Decision
title: "How okf merge-driver merges a record whose only conflict is its stamps"
description: "`okf merge-driver`, a git merge driver `okf init` turns on through `.gitattributes` and each clone's git config, masks each run of sign-off stamp fields, merges the rest with git's own three-way merge, and keeps the stamps when both sides hold the same text, up to a trivial edit, and a `generated` that means the same, taking `status` from the side that signed it off, or a `draft` from either side once they revoked every sign-off, or else re-stamps the merge from the clock as `okf-tools/<version>`, a `stable` record, or one with no `status`, back to `status: draft`; a stub `okf mv --stub` left on one side stops the merge, and any other conflict keeps git's markers."
tags:
  - frontmatter
  - git
  - merges
  - okf-merge-driver
  - okf-mv
  - refusals
  - status
  - verification
sources:
  - id: frontmatter-draft-status
    resource: ../../src/frontmatter/draft-status.ts
    title: src/frontmatter/draft-status.ts, the edit that sets a record back to draft
  - id: frontmatter-merge
    resource: ../../src/frontmatter/merge.ts
    title: src/frontmatter/merge.ts, which masks and restores the stamps
  - id: frontmatter-read
    resource: ../../src/frontmatter/read.ts
    title: src/frontmatter/read.ts, whose trust tier judges a clean merge
  - id: frontmatter-touch
    resource: ../../src/frontmatter/touch.ts
    title: src/frontmatter/touch.ts, the re-stamp the merge ends with
  - id: git
    resource: ../../src/git.ts
    title: src/git.ts, whose mergeFile runs git merge-file
  - id: merge-config
    resource: ../../src/merge-config.ts
    title: src/merge-config.ts, the git config that turns the driver on
  - id: merge-driver
    resource: ../../src/merge-driver.ts
    title: src/merge-driver.ts, the okf merge-driver command
  - id: merge-verified
    resource: ../../src/frontmatter/merge-verified.ts
    title: src/frontmatter/merge-verified.ts, which merges the verified events
  - id: mv-stub
    resource: ../../src/mv-stub.ts
    title: src/mv-stub.ts, which tells a stub from any other record
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: order-events
    resource: ../../src/frontmatter/order-events.ts
    title: src/frontmatter/order-events.ts, which places each added event by its time
  - id: revoke
    resource: ../../src/frontmatter/revoke.ts
    title: src/frontmatter/revoke.ts, whose isRevocable tells a revoked sign-off from history
  - id: signed-stamps
    resource: ../../src/frontmatter/signed-stamps.ts
    title: src/frontmatter/signed-stamps.ts, which takes a kept sign-off's status from its own side, and keeps a draft once every sign-off is revoked
  - id: trivial-edit
    resource: ../../src/trivial-edit.ts
    title: src/trivial-edit.ts, whether two versions differ only by a trivial edit
  - id: verified-events
    resource: ../../src/frontmatter/verified-events.ts
    title: src/frontmatter/verified-events.ts, which reads each version's verified events
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-25T10:24:00Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T22:46:12Z" }
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T22:28:46Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:45:57Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:22:16Z" }
  - { by: "human:jjloneman", at: "2026-12-19T03:00:18Z" }
  - { by: "human:jjloneman", at: "2026-12-19T08:25:54Z" }
  - { by: "human:jjloneman", at: "2026-12-25T01:38:00Z" }
  - { by: "human:jjloneman", at: "2026-12-25T05:49:35Z" }
  - { by: "human:jjloneman", at: "2026-12-25T10:59:18Z" }
---

# How okf merge-driver merges a record whose only conflict is its stamps

Every `okf verify` rewrites a record's `verified` and `status`, and every `okf touch` its `generated`, so two branches that each signed off or re-stamped the same record conflict on those lines even when the body merged cleanly. As of 2026-11-28, one pull request in a personal project hit it twice in an hour, and each time the session hand-merged the stamp, re-verified and pushed again. The resolution is mechanical, so okf-tools makes it.

## Decision

- **A git merge driver, `okf merge-driver`**, that a repo enables for its records with a `merge=okf` line in `.gitattributes` and two `git config` settings per clone, so a stamp-only conflict resolves during the merge itself (#163).[^merge-driver]
  - Git passes it `%O %A %B %P`, the three versions and the path, after a `--`, and `--marker-size=%L` and the labels `%S`, `%X` and `%Y` as flags, so the markers it leaves match git's own. Each value follows its flag's `=`, so a label that starts with `-`, such as a patch's subject under `git am -3`, isn't read as a flag.
  - It needs no repo config, bundle, or signer: git chose the file by its attribute.
  - **Rejected:** an `okf resolve <paths>` command run after a conflicting merge, the owner's call on #163: the merge stops first, and someone has to notice and run it.
- **`okf init` sets it up**, as of 2026-11-29 (#198): it writes the `.gitattributes` lines for each bundle between markers, sets `merge.okf.name` and `merge.okf.driver` in the clone it's run in, and fails `okf init --check` while either is missing or out of date, the owner's call on #198. The details, and the options each beat, are in [What `okf init` writes](init.md).[^merge-config]
  - **Rejected:** `.gitattributes` alone, with a README step for each clone, which a clone that skips it gets wrong silently: git ignores `merge=okf` and merges the records as text.
  - **Rejected:** a committed file each clone pulls in with `include.path`, which still takes one `git config` per clone.
  - The driver runs `node_modules/.bin/okf`, or `node src/okf-bin.ts` in okf-tools' own clone, and `git merge-file` when that can't start, so git stops with its own markers rather than the current side alone. okf-tools turns it on for `docs/decisions` and `docs/references`, and its `prepare` script sets each clone up on `pnpm install`.
  - As of 2026-12-15 ([#475]), a repo that lists `merge-driver` in `okf.skip` gets neither the lines nor the git config, and `okf init --check` passes without them. `okf init` removes neither, so a clone already set up keeps its driver.
- **It merges as git would first**, with `git merge-file`, run from the repo so its `merge.conflictStyle` applies, and with the histogram diff, which git's own `ort` merge uses, and keeps a clean merge as git made it, with one exception; a conflict sends it on to the stamps.[^git]
  - **The exception:** a clean merge that differs from either side beyond the stamps and a trivial edit, under a sign-off that still reads as current by OKF v0.3's trust tier, is re-stamped as a stamp-only merge is, below.[^frontmatter-read] When that re-stamp refuses, it exits `1`, so git stops rather than commit a sign-off over text no one reviewed. That happens when the stamp lines aren't adjacent, such as one side re-stamping a body edit while the other signs off the old body: git merges them cleanly, and the result would read as signed off for a text no one reviewed.
  - A clean merge equal to a side, or to both apart from the stamps and a trivial edit, such as two sign-offs renewed on lines apart, or a link repaired on one side and a sign-off on the other, or with no current sign-off, is kept byte for byte, so a file that isn't a record merges as it always did.
  - A trivial edit is formatting, whitespace or link repair in the body, which OKF v0.3 §5.2 says doesn't change `generated.at`[^okf-spec], judged as `okf check`'s `T006` judges it, so a merge it keeps passes `T006` (see [How okf check judges whether a sign-off still holds](trust-rules.md)); the frontmatter apart from the stamps must be the same, or mean the same, read by the YAML 1.2 core schema and as text, as of [#401], so a side that only quoted values, as `okf format` quotes them, or only reordered keys or edited a YAML comment in the frontmatter, still holds the merged text.[^trivial-edit]
  - An edit the re-stamp rules exempt, such as a change to `tags` alone, still counts as an edit here, so it can send a clean merge back for sign-off; that's left, since telling one apart needs the whole diff of both sides.
  - **Rejected:** keeping every clean merge as git made it, which left that case reading as signed off.
  - Git doesn't pass a driver its `-X` options, such as `-X theirs`, so a conflict one of them would have settled stops at markers instead.
- **The stamps are `verified`, `generated`, `x-okf-restamp-reason`, and a `status` that's `draft` or `stable`**: the fields `okf verify` and `okf touch` write.[^frontmatter-merge]
  - A status of anything else, such as `deprecated`, is a change someone meant, so it merges, or conflicts, like any other line.
  - `stale_after`, which `okf verify --stale-in` writes, isn't a stamp: it's a person's choice of how long a sign-off holds, so two different ones conflict for that person to settle.
  - **Rejected:** `verified` and `generated` alone, as the issue first named them: a sign-off also sets `status: stable`, and a re-stamp writes its reason, so each side's own stamp would still conflict.
- **It masks each run of stamp fields on adjacent lines as one placeholder line**, named for the field above the run, in each of the three versions, then merges again with `git merge-file`; when that's clean, only the stamps conflicted.[^frontmatter-merge]
  - One line for a whole run means a sign-off's `verified` and a re-stamp's reason, both written after `generated`, don't conflict for being added in the same place, which is the common case when one branch re-stamps a record a cited file changed under and another signs it off.
  - Masking edits by position, through the frontmatter module's own parse and refusals, so every byte outside the stamps is merged by git, untouched.
  - **Rejected:** one placeholder per field, which left that common case as a conflict.
  - **Rejected:** taking the stamp lines out of all three versions and merging the rest, which would make two edits on either side of the stamps adjacent, and git conflicts on adjacent edits.
  - **Rejected:** a text diff of its own, which would merge the body differently from git, and drop the repo's `merge.conflictStyle`.
- **The merged record keeps the current side's stamps**, `%A`'s, and adds each stamp field only the other side has, so neither side's field is lost, unless the common ancestor had the field and one side took it out, as a sign-off takes out a re-stamp's reason: that removal is a change like any other, so it merges as one.[^frontmatter-merge]
  - A field goes back in the placeholder its side wrote it under, else the other side's, else the first the merge kept, as when one side added a field just above the run, which renames its placeholder. Only a merge that kept no placeholder at all leaves git's markers for a person.
- **`verified` merges event by event, three ways**, as of 2026-12-13, since OKF v0.3 §5.3 keeps each sign-off as history and the owner chose in [#386] that okf-tools keeps it, so a merge keeps both sides' sign-offs.[^merge-verified]
  - An event is the same on every side when its `by` names the same actor and its `at` the same instant, however each is written.
  - An event only one side added goes in; one the ancestor had and one side took out, as a renewal or a revocation does, stays out.
  - The current side's events keep their text and their order, and each added one is written among them, every value quoted, as `okf verify` writes one; a bare event becomes a `-` list first.
    - As of 2026-12-18, an added event is laid out as `okf.style`'s `match`, the default, lays one out, read from the merged record's text: a block mapping when any event there is one, or when one line would pass 80 columns, else one line ([#503]; see [How okf-verify writes and commits records](writes.md)).
    - **Rejected:** reading the repo's `okf.style`, since the okf config, `okf.config.json` or `package.json`, may itself be mid-merge, and a driver reads only the three versions git hands it.
    - An added event keeps every field it was written with, each value quoted, or `~` for a null one; one with no fields is written `{}`.
  - **An added event goes where its time falls**, right after the last event that isn't later than it, as of 2026-12-19, the owner's call on [#537]; before, the other side's events all went after the current side's, so a list could end out of time order.[^order-events]
    - It's for a person reading the list: OKF v0.3 §5.2 says the most recent check is the event with the latest `at`, not the last one, and no state, trust tier or sign-off in okf-tools depends on the order.
    - The common ancestor's events keep their order, and an added one may go between them, so two merges of the same branch keep the order the first one made.
    - On a tie, the current side's event comes first.
    - An added event whose `at` can't be read goes last, and no added event goes before one whose `at` can't be read.
    - An added event never goes before one that precedes it on its own side, so a side that wasn't in time order isn't sorted again.
    - A layout where moving an event would change another, such as a block scalar that keeps its blank lines, leaves the added events last rather than stop the merge.
    - **Known limitation:** when both sides add the same event in different places, such as one merged by an older okf-tools, git can merge the two cleanly and keep both copies, and the next merge of that record's stamps stops at markers.
    - **Rejected:** sorting every event by `at`, which moves ones already merged.
    - **Rejected:** the ancestor's events first, then both sides' additions sorted, which puts a list an earlier merge sorted out of order on the next one.
    - **Rejected:** breaking a tie by actor name, so a merge either way gives the same list, since a name says nothing about when.
    - **Rejected:** leaving git's markers on an `at` that can't be read, which stops a person for an event OKF has readers ignore.
  - The record is edited in a fixed number of steps, one per event it should hold, then the removals, then a check that it holds those events and every other field as before, then the order, checked the same way, so no input can keep it editing.
  - A `verified` holding an anchor, alias, tag or comment in any version, the common ancestor's included, a value that isn't text or null, such as a number, or an event written twice, or one event two versions write with different fields, leaves git's markers for a person, since the edits can't carry them across unchanged and either copy of a changed event loses the other's change; a `verified` every version writes the same is kept as it is, whatever it holds.[^verified-events]
  - **Rejected:** keeping only the current side's `verified`, as before [#386], which lost the other side's sign-off from the history, though the re-stamp after the merge leaves neither current.
  - **Rejected:** writing the merged list again from scratch, which re-serializes events neither side changed, as OKF v0.3 §4 advises against.
  - **Rejected:** keeping the side with the newer sign-off, which is no more right, since neither side signed off the merged text.
- **When both sides hold the merged text, up to a trivial edit, and a `generated` that means the same, it keeps those stamps**, as of [#387], such as two branches that each signed off the same text: a sign-off on either side covers that text, as §5.2 reads, so the record stays signed off.[^merge-driver]
  - Since [#401], `generated` is read by what it means, so one quoted on one side only, as `okf format` quotes it, is the same.
  - It keeps the current side's other stamps, except those that go with a sign-off, below, and merges both sides' `verified` events, as above, so the note says it kept both sides' sign-offs.
    - As of 2026-12-25 ([#556]), when the merged record holds no `verified` event, such as after the sides revoked the only one, or when no one ever signed it off, the note says it has no sign-off instead. An event older than `generated.at` still counts as one kept, and one without both a `by` and an `at` doesn't, since OKF v0.3 §5.2 has readers ignore it.
  - **A sign-off it keeps brings its own side's `status` and `x-okf-restamp-reason`**, as of 2026-12-24 ([#549]), since `okf verify` sets the one and takes out the other as it signs. Before, both came from the current side, so a record signed off on the other side, and still a draft on this one, landed as a `draft` with a current sign-off, which `T002` flags.[^signed-stamps]
    - The side is the first, the current side before the other, that isn't a `draft` and holds a sign-off that's still in the merged record and counts there as `T002` counts one: at or after `generated.at` (OKF v0.3 §5.3), and not ahead of the clock.
    - A field that side lacks is left out, since `okf verify` never adds a `status`, so one signed off with none doesn't gain the other side's `draft`.
    - With no such side, both fields go back as any stamp does, above, so a sign-off that's old, or that one side revoked, never brings its side's `stable` over the current side's `draft`, and a `stable` current side stays `stable` beside the other side's draft, as before, unless the sides revoked every sign-off, below.
    - A sign-off dated ahead of the clock leaves this side's draft a draft too, so `T002` flags it once the clock passes that date; signing it off again settles it.
    - A `draft` one side set by hand under a current sign-off gives way to the other side's `stable`, whichever side is current, since `okf verify` would have set it.
    - **Rejected:** writing `stable` whenever a kept sign-off is current, which would add a `status` that neither side had.
    - **Rejected:** merging `status` three ways against the common ancestor, which has none when both sides added the record, the case [#549] reports.
    - **Rejected:** judging the sign-off by the trust tier, which reads no clock, so one dated years ahead by a wrong time zone would turn a draft `stable`.
  - **Once the sides between them revoked every sign-off that held the record, it's a `draft` when either side is**, whichever side is current, as of 2026-12-25, the owner's call on [#553]. Before, the current side's `stable` won, so a record one side had revoked and set back to `draft` came out `stable` with no sign-off.[^signed-stamps]
    - It applies when the sides took out an event the common ancestor had, one `okf verify --revoke` would take out: at or after `generated.at`, or with an `at` that's missing or can't be read.[^revoke] An event older than `generated.at` that a side only took out of the history isn't a revocation.
    - It also needs no event left in the merged record that still holds it `stable`, as `--revoke` judges that: at or after `generated.at`, or dated ahead of the clock. An older event left as history holds nothing.
    - `status` is written as the first side that's a `draft` wrote it, the current side before the other, also when the other side took `status` out, which OKF v0.3 §5.4 reads as `stable`.
    - `x-okf-restamp-reason` goes back as any stamp does, since a revocation writes none.
    - When neither side is a `draft`, the record stays as the current side has it, `stable` with no sign-off, which the `unsigned-not-draft` house rule (`H018`) reports where a repo turns it on. That's what two signers get who each ran `okf verify --revoke` on their own branch: each revocation leaves the record `stable`, since the other's sign-off still holds it there, so neither side is a `draft`. The decision on [#553] covers a `draft` on either side, and leaves this case as it was.
    - A record no one ever signed off merges as before, the current side's `status` winning: no one revoked anything, so a `status` one side set by hand is that side's own edit.
    - **Rejected:** merging `status` three ways against the common ancestor, which keeps a one-sided change, but has no ancestor to read when both sides added the record, as above.
    - **Rejected:** leaving it as it was, the current side's `status` winning, which leaves a record no one has signed off reading as settled.
  - Two different `generated` stamps mean one side re-stamped the text as changed, so the merge is re-stamped, below, rather than keep a sign-off from before that change.
  - **Rejected:** re-stamping every stamp-only merge, the owner's call on #163, reversed on #387 by §5.2's text: it sent a record two branches had each signed off, unchanged, back for a third sign-off.
- **Otherwise it re-stamps the record as `okf touch --draft` would, with a reason**, so the merge comes out to be signed off again.[^frontmatter-touch]
  - `generated.at` is the clock, normally later than either sign-off, so the record shows as changed, and `okf check` reports it, until someone signs off the merged text. A sign-off in the same second as the merge, or one from a clock that runs ahead, still reads as current; that case is left, since it needs a sign-off and a merge within one second.
  - A `stable` record goes back to `status: draft`, and, as of 2026-12-16 ([#491]), one with no `status` gets it, since OKF reads it as `stable` (§5.4); any other status is kept.[^frontmatter-draft-status]
    - A record it can't write that status in safely is one the re-stamp refuses, below, so git's own merge is kept, and the note says why.
  - `x-okf-restamp-reason` says a merge combined two versions, so no sign-off covers the merged text, which `okf check`'s `T001` quotes to whoever signs it off.
  - **Rejected:** keeping the newer of the two stamps as they were, the owner's call on #163: neither side signed off the combined body.
- **`generated.by` is `okf-tools/<version>`**, the producer of the merged text, and there's no `--by`.[^merge-driver]
  - The `git config` line is shared by everyone who merges in that clone, so a name in it would credit the wrong person, and git passes the driver no actor.
  - **Rejected:** keeping the current side's `generated.by`, which would credit that producer with a text it never wrote.
  - **Rejected:** a `--by` flag in the `git config` line, for the reason above.
- **When one side moved the record and left a stub, it writes git's own merge, clean or not, and exits `1`**, as of [#390], the owner's call, so git stops the merge, with a note that names the path the record moved to.[^merge-driver]
  - `okf mv --stub` leaves a deprecated record with no body at the old path, whose `superseded_by` names the new one (see [How okf mv moves a record and fixes the links to it](mv.md)). Merging the stamps would put the other side's sign-off on the stub, which no one signed off, and leave the moved record without it.
  - A side counts when it's such a record, by `readStubTarget`[^mv-stub], and it took the place of the ancestor's content: the ancestor had a body, or another `description`. So a record with no body that `okf deprecate` retired in place merges as before, and so does a stub the ancestor already was.
  - When both sides left a stub, git merges the two like any file.
  - **Rejected:** merging it and documenting the result, which leaves a sign-off on a record its signer never read, with `okf check --strict` passing.
- **Anything else gets git's own merge, markers and all, and exits `1`**, so git stops the merge as it would without the driver.[^merge-driver]
  - That covers a conflict in the body or in any other field, a file the pattern catches that has no frontmatter, isn't UTF-8 text, or whose frontmatter the editor refuses, and a record the re-stamp refuses. For a file both sides added, git passes an empty ancestor, which it reads as one with no stamps.
  - A file that merged cleanly is written as git merged it, whatever it holds, so a non-record the pattern catches merges as it always did.
  - It prints why it left markers, one line, so a person knows the driver ran, on stderr, since git passes a driver's stdout through to its own, where `git merge-tree` prints a tree.
  - Anything thrown while it plans, such as a scratch folder it can't make, keeps git's own merge, so git's result is never lost, and exits `1`, since a clean merge it couldn't judge may need a sign-off.
- **It never adds or changes a `verified` entry of its own, and never commits**: git commits a merge it resolved, as it would any clean merge, and signing off stays the person's call (see [Who verifies a record](who-verifies.md)).

## Why

- The conflict is in lines that record who signed off which text, not in what the record says, so a machine can resolve it, but only by sending the merged text back for review.
- Resolving during the merge means a session merging `main` never stops for it, where a command run after would.
- Reusing `git merge-file` and the frontmatter editor means the driver adds no merge logic of its own that could disagree with git's, or edit a record differently from `okf touch`.

## Links

- [Issue #163][#163], where the driver and the draft were decided
- [Issue #198][#198], setting the driver up from `okf init`
- [Issue #386][#386], keeping every `verified` event as history, so a merge keeps both sides' sign-offs
- [Issue #387][#387], which keeps the stamps when both sides hold the same text, per OKF v0.3 §5.2
- [Issue #401][#401], which reads a value quoted on one side only as the same value
- [Issue #390][#390], which made a merge stop at a stub
- [Issue #475][#475], which let a repo leave the driver out of `okf init`
- [Issue #491][#491], which had a merge draft a record with no `status`
- [Issue #503][#503], which lays out an added event as `okf.style`'s `match` does
- [Issue #537][#537], which places each added event by its time
- [Issue #549][#549], which takes `status` from the side whose sign-off a merge keeps
- [Issue #553][#553], which keeps a `draft` once the sides revoked every sign-off
- [Issue #556][#556], which stopped the note claiming sign-offs the merged record doesn't hold
- [How okf mv moves a record and fixes the links to it](mv.md)
- [How okf new and okf touch stamp generated](new-and-touch.md)
- [What `okf init` writes, and how it keeps the agent block current](init.md)
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [Who verifies a record](who-verifies.md)

[^frontmatter-draft-status]: `src/frontmatter/draft-status.ts`, the edit that sets a record back to `draft`.

[^frontmatter-merge]: `src/frontmatter/merge.ts`, which masks and restores the stamps.

[^frontmatter-read]: `src/frontmatter/read.ts`, whose trust tier judges a clean merge.

[^frontmatter-touch]: `src/frontmatter/touch.ts`, the re-stamp the merge ends with.

[^git]: `src/git.ts`, whose `mergeFile` runs `git merge-file`.

[^merge-config]: `src/merge-config.ts`, the git config that turns the driver on, and the command it runs.

[^merge-driver]: `src/merge-driver.ts`, the `okf merge-driver` command.

[^merge-verified]: `src/frontmatter/merge-verified.ts`, which merges the `verified` events three ways.

[^mv-stub]: `src/mv-stub.ts`, whose `readStubTarget` tells a stub from any other record.

[^okf-spec]: OKF v0.3 §5.2: "A trivial edit (format, whitespace, link repair) does not change `generated.at`."

[^order-events]: `src/frontmatter/order-events.ts`, which places each added event by its time, and moves it there.

[^revoke]: `src/frontmatter/revoke.ts`, whose `isRevocable` says which events `okf verify --revoke` takes out.

[^signed-stamps]: `src/frontmatter/signed-stamps.ts`, which puts the stamps back, takes a kept sign-off's `status` from its own side, and keeps a `draft` once the sides revoked every sign-off.

[^trivial-edit]: `src/trivial-edit.ts`, whether two versions differ only by a trivial edit.

[^verified-events]: `src/frontmatter/verified-events.ts`, which reads each version's `verified` events and refuses those it can't carry across.

[#163]: https://github.com/jjloneman/okf-tools/issues/163
[#198]: https://github.com/jjloneman/okf-tools/issues/198
[#386]: https://github.com/jjloneman/okf-tools/issues/386
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#390]: https://github.com/jjloneman/okf-tools/issues/390
[#401]: https://github.com/jjloneman/okf-tools/issues/401
[#475]: https://github.com/jjloneman/okf-tools/issues/475
[#491]: https://github.com/jjloneman/okf-tools/issues/491
[#503]: https://github.com/jjloneman/okf-tools/issues/503
[#537]: https://github.com/jjloneman/okf-tools/issues/537
[#549]: https://github.com/jjloneman/okf-tools/issues/549
[#553]: https://github.com/jjloneman/okf-tools/issues/553
[#556]: https://github.com/jjloneman/okf-tools/issues/556
