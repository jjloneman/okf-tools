---
type: Decision
title: "How okf check judges whether a sign-off still holds"
description: "`okf check` runs okf-tools' own `T` trust rules beside the spec rules: a draft is a notice unless `okf.drafts` says allow, warn or block, a sign-off counts only while current as OKF v0.3 defines it, a body or frontmatter changed since the base branch, beyond formatting, whitespace and link repair, under a sign-off the base already held that still counts is an error, and a file in the repo that a record's `sources` cite is noted, never failing `--strict`, when a commit outside the history of the record's re-stamps and sign-offs changed it beyond its layout and where its named imports come from, an action pin moved within its major version, a rename with no change but a module's layout and where its imports come from, or a module split the record's `sources` follow, and fails when it's gone, naming where git renamed it or a split moved its code; `--changed` reports only on what the branch changed."
tags:
  - change-detection
  - ci
  - config
  - okf-check
  - okf-verify
  - pull-requests
  - sources
  - staleness
  - timestamps
  - verification
sources:
  - id: action-pins
    resource: ../../src/action-pins.ts
    title: src/action-pins.ts, whether two versions of a workflow differ only in action pins within a major version
  - id: branch-moves
    resource: ../../src/branch-moves.ts
    title: src/branch-moves.ts, where the files a changed record names went on the branch
  - id: check-history
    resource: ../../src/check-history.ts
    title: src/check-history.ts, the history okf check reads for the source rules
  - id: cited-sources
    resource: ../../src/cited-sources.ts
    title: src/cited-sources.ts, the paths a record's sources cite
  - id: code-layout
    resource: ../../src/code-layout.ts
    title: src/code-layout.ts, whether two versions of a module differ only in layout
  - id: commonmark
    resource: https://spec.commonmark.org/0.31.2/
    title: CommonMark specification, version 0.31.2
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which reads the okf config, from okf.config.json or package.json
  - id: content-keys
    resource: ../../src/content-keys.ts
    title: src/content-keys.ts, which frontmatter keys say something else in two versions of a record
  - id: content-values
    resource: ../../src/content-values.ts
    title: src/content-values.ts, a record's frontmatter as the values it says
  - id: file-commits
    resource: ../../src/file-commits.ts
    title: src/file-commits.ts, the commits that changed several files
  - id: footnote-follow
    resource: ../../src/footnote-follow.ts
    title: src/footnote-follow.ts, whether a body's footnotes only follow their sources
  - id: frontmatter-read
    resource: ../../src/frontmatter/read.ts
    title: src/frontmatter/read.ts, getTrustTier, isCurrentVerification and isStandingSignOff
  - id: git
    resource: ../../src/git.ts
    title: src/git.ts, running git, its config and base ref, and commits
  - id: git-blobs
    resource: ../../src/git-blobs.ts
    title: src/git-blobs.ts, a file's text at a commit, and its diff since
  - id: git-history
    resource: ../../src/git-history.ts
    title: src/git-history.ts, the commits that changed a path
  - id: git-renames
    resource: ../../src/git-renames.ts
    title: src/git-renames.ts, the files renamed with no change, and the chain of two diffs
  - id: group-closure
    resource: ../../src/group-closure.ts
    title: src/group-closure.ts, the modules a split's group takes in before it's judged
  - id: import-only
    resource: ../../src/import-only.ts
    title: src/import-only.ts, which cited files changed only in where their named imports come from, or in action pins
  - id: import-order
    resource: ../../src/import-order.ts
    title: src/import-order.ts, whether the modules a file loads still run in the same order
  - id: import-split
    resource: ../../src/import-split.ts
    title: src/import-split.ts, a module's named imports split from the rest of its text
  - id: last-stamp
    resource: ../../src/last-stamp.ts
    title: src/last-stamp.ts, which re-stamp or sign-off a record's files are compared with after a merge
  - id: load-effects
    resource: ../../src/load-effects.ts
    title: src/load-effects.ts, whether a top-level declaration runs no code as its module loads
  - id: markdown-blocks
    resource: ../../src/markdown-blocks.ts
    title: src/markdown-blocks.ts, where a body's blocks start, as CommonMark reads them
  - id: markdown-code
    resource: ../../src/markdown-code.ts
    title: src/markdown-code.ts, the masks that blank a body's code for every reader
  - id: markdown-containers
    resource: ../../src/markdown-containers.ts
    title: src/markdown-containers.ts, the blockquotes and list items a line continues or opens
  - id: markdown-html
    resource: ../../src/markdown-html.ts
    title: src/markdown-html.ts, the seven kinds of HTML block and what ends each
  - id: markdown-leaves
    resource: ../../src/markdown-leaves.ts
    title: src/markdown-leaves.ts, the code, fences and definitions a line starts inside its containers
  - id: module-chunks
    resource: ../../src/module-chunks.ts
    title: src/module-chunks.ts, a module read as whole top-level declarations
  - id: module-loads
    resource: ../../src/module-loads.ts
    title: src/module-loads.ts, what each module of inert declarations loads
  - id: moved-code
    resource: ../../src/moved-code.ts
    title: src/moved-code.ts, whether a moved name's new module is its old module moved whole
  - id: moved-groups
    resource: ../../src/moved-groups.ts
    title: src/moved-groups.ts, which moved names still name the code they did
  - id: moved-records
    resource: ../../src/moved-records.ts
    title: src/moved-records.ts, which records a changed record names moved with a change
  - id: moved-sources
    resource: ../../src/moved-sources.ts
    title: src/moved-sources.ts, which cited modules git moved with only their layout and imports changed
  - id: moved-split
    resource: ../../src/moved-split.ts
    title: src/moved-split.ts, whether a group of modules holds the same declarations, split differently
  - id: moved-stamps
    resource: ../../src/moved-stamps.ts
    title: src/moved-stamps.ts, the stamps another side of a merge wrote at a record's old path
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: record-arrivals
    resource: ../../src/record-arrivals.ts
    title: src/record-arrivals.ts, the commits that brought a record to its path, read for where it came from
  - id: record-bases
    resource: ../../src/record-bases.ts
    title: src/record-bases.ts, the base record each changed record's sign-off came from
  - id: record-lineage
    resource: ../../src/record-lineage.ts
    title: src/record-lineage.ts, a record's commits followed back across its moves
  - id: record-origin
    resource: ../../src/record-origin.ts
    title: src/record-origin.ts, which record one that a commit moved came from
  - id: record-restamps
    resource: ../../src/record-restamps.ts
    title: src/record-restamps.ts, whether a commit re-stamped or signed off a record, against its parents
  - id: renamed-sources
    resource: ../../src/renamed-sources.ts
    title: src/renamed-sources.ts, which cited files git renamed with no change
  - id: restamp-commits
    resource: ../../src/restamp-commits.ts
    title: src/restamp-commits.ts, which commits re-stamped or signed off a record
  - id: source-changes
    resource: ../../src/source-changes.ts
    title: src/source-changes.ts, the records okf verify signs off again for a cited file's change
  - id: source-messages
    resource: ../../src/source-messages.ts
    title: src/source-messages.ts, what T007 and T008 say of a cited file
  - id: source-rules
    resource: ../../src/source-rules.ts
    title: src/source-rules.ts, the rules on a record's sources
  - id: spec-readers
    resource: ../../src/spec-readers.ts
    title: src/spec-readers.ts, the readers okf check's rules share
  - id: spec-rules
    resource: ../../src/spec-rules.ts
    title: src/spec-rules.ts, the rules the spec states
  - id: split-groups
    resource: ../../src/split-groups.ts
    title: src/split-groups.ts, which of a record's modules a declaration moved between
  - id: split-sources
    resource: ../../src/split-sources.ts
    title: src/split-sources.ts, which cited modules a split changed and the record follows
  - id: split-trace
    resource: ../../src/split-trace.ts
    title: src/split-trace.ts, where each declaration of a group is at the other of two commits
  - id: trivial-edit
    resource: ../../src/trivial-edit.ts
    title: src/trivial-edit.ts, whether two bodies differ only by a trivial edit
  - id: trust-events
    resource: ../../src/trust-events.ts
    title: src/trust-events.ts, the sign-offs, change time and body the trust rules read
  - id: trust-rules
    resource: ../../src/trust-rules.ts
    title: src/trust-rules.ts, the trust rules
  - id: unsigned-record
    resource: ../../src/unsigned-record.ts
    title: src/unsigned-record.ts, the house rule I204 gives way to
  - id: unstamped-change
    resource: ../../src/unstamped-change.ts
    title: src/unstamped-change.ts, T006, and the keys it names
  - id: validate-py
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/skills/okf-generate/scripts/validate.py
    title: Upstream's validate.py, at the pinned commit
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2027-01-01T05:50:38Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T22:46:12Z" }
  - { by: "human:jjloneman", at: "2026-12-14T01:49:20Z" }
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T21:39:42Z" }
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:09:31Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:12:56Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:20:07Z" }
  - { by: "human:jjloneman", at: "2026-12-15T01:57:56Z" }
  - { by: "human:jjloneman", at: "2026-12-15T03:07:16Z" }
  - { by: "human:jjloneman", at: "2026-12-15T03:57:40Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T06:52:35Z" }
  - { by: "human:jjloneman", at: "2026-12-15T15:52:16Z" }
  - { by: "human:jjloneman", at: "2026-12-15T16:28:35Z" }
  - { by: "human:jjloneman", at: "2026-12-15T17:10:21Z" }
  - { by: "human:jjloneman", at: "2026-12-15T18:13:15Z" }
  - { by: "human:jjloneman", at: "2026-12-16T01:33:50Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:45:57Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
  - { by: "human:jjloneman", at: "2026-12-17T03:30:52Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:22:59Z" }
  - { by: "human:jjloneman", at: "2026-12-25T06:06:04Z" }
  - { by: "human:jjloneman", at: "2026-12-25T13:20:46Z" }
  - { by: "human:jjloneman", at: "2027-01-01T06:09:21Z" }
---

# How okf check judges whether a sign-off still holds

[How okf check numbers, ranks and reports its rules](check-rules.md) covers the spec rules. [#45] adds what no general OKF checker judges: whether a record's sign-off still means what it says, and a gate that fails a pull request which changes a signed-off record without re-stamping it.

## Decision

As of 2026-11-27, from `src/trust-rules.ts`[^trust-rules], `src/source-rules.ts`[^source-rules], `src/spec-rules.ts`[^spec-rules], `src/check-history.ts`[^check-history], `src/restamp-commits.ts`[^restamp-commits], `src/check.ts`, and `src/config.ts`[^config]:

- **A sign-off is current as OKF v0.3 counts one**[^okf-spec]: as of 2026-12-13, its `at` is at or after `generated.at`, to the millisecond, or `generated.at` is missing or can't be read (§5.3). §5.3's "Consumers MUST calculate the trust tier only from current events" is the basis for "changed since sign-off", not house policy.
  - Every event counts, history included, by any actor, as `getTrustTier` and `I204` read them, since `okf verify` keeps the signer's earlier events beside the latest one ([#386]).[^frontmatter-read]
  - §5.3 reads no clock, so the trust tier counts an event dated ahead of it, and `T004` warns about it.
  - **okf-tools' own rules add the clock:** `T002`, `T005`, `T006` and the source rules count an event only when it's current and not ahead of the clock (`isStandingSignOff`), as [#92] settled for listings, so an event dated years ahead can't keep them quiet through every later re-stamp. They report each actor once, by its latest event that counts.
    - **Rejected:** counting events ahead of the clock in these rules too, as §5.3 does for the tier; a wrong time zone would then hide every change from them until the clock passed it.
  - **Rejected:** comparing to the whole second, as before [#386]: a sign-off at `…00.100Z` read as current against a `generated.at` of `…00.900Z`, raising the tier.
  - `readChangedAt` alone reads the last change time, `generated.at`, so a spec that moves it to a new key (upstream issue 28) changes one function.
  - As of 2026-12-13, it reads it only from a `generated` with a `by`, through `readGeneratedAt`, as `I204` does, since OKF ignores a family entry missing its required key (§5.2, §11.2) ([#379]).[^trust-events]
    - So a `generated` with no `by`, or a null or empty one, judges no sign-off for `T001`, `T002`, `T003`, `T006` or the source rules, and `okf status` and `okf verify --revoke` read it the same way.
- **Two of upstream's information findings join the spec rules**, with `validate.py`'s codes and wording[^validate-py]: `I201` for a record past its `stale_after`, and `I204` for one whose every `verified` event is older than `generated.at`. Both are `info` and never fail a run.
  - **`I204` skips a `status: draft` record**, as [#146] asked, a deliberate departure from `validate.py`: `T001` says the same of a draft and why, so a re-stamped draft gets one notice, not two that say much the same.
  - Under `okf.drafts: allow`, which turns `T001` off, nothing reports a re-stamped draft, as `allow` asks.
  - **Rejected:** keeping `I204` and folding its point into `T001`'s message, which leaves the two notices [#146] is about.
  - **`I204` gives way to the `unsigned-not-draft` house rule too**, as of 2026-12-16 ([#491]): while that rule is on, a record it reports gets its finding alone, which says the same and what to do.[^unsigned-record] A record it passes, such as a `deprecated` one, keeps its `I204` (see [Which house rules okf check runs, and how a repo turns them on](house-rules.md)).
- **okf-tools' own rules take `T` codes**, `T001` to `T008`, a letter upstream doesn't use, so a later upstream rule never collides with one.
  - **Rejected:** `E3xx` and `W3xx` codes in upstream's style. Upstream's letter names the severity, and `okf.drafts` changes the draft rule's, so its code would change with the config.
- **`T001 draft` notes a `status: draft` record, at a severity `okf.drafts` sets:** unset, a notice; `allow`, nothing; `warn`, a warning, which `--strict` fails on; `block`, an error, for a branch that must not merge drafts.
  - **A draft whose every sign-off is older than `generated.at` says why it needs signing off again**, as [#146] asked: it says when the record was marked as changed, names the latest `verified` entry by its time, says that sign-off no longer covers the record, citing §5.3, and that its status is back to draft, and, when the base branch holds a copy to compare, says whether the record's text changed since or only its frontmatter differs. The text is the body, compared character for character apart from line breaks, so a re-wrap `T006` passes is still named to the person about to sign off.
    - **It names the frontmatter keys that changed**, as of [#490], by the comparison `T006` makes below, whether the body changed too or not, so the person about to sign off knows to read them. When its frontmatter can't be compared key by key, it says only that the frontmatter changed.[^unstamped-change]
  - **The message runs cause, then step, then conclusion**, as the owner asked on [#203]: marked as changed after the sign-off, so the sign-off no longer covers the record, so its status is back to draft. Before [#203] it opened with the conclusion, "the record is a draft, and … no longer counts", which read backwards.
  - **The finding carries each fact on its own in `draft`**, as [#203] chose: `signedOffBy`, `signedOffAt`, `changedAt`, and, when they can be read, `changedBy`, `reason` and `change`, so the sign-off comment lays them out, as the review comment did until [#329], without reading them back out of the message.[^trust-rules] A draft never signed off carries none.
    - **`changedKeys` lists the frontmatter keys that changed**, as of [#490], empty when none that counts did and missing when they can't be compared, so the sign-off comment names them too. The owner picked it over leaving them in the message alone, where someone who signs off from the comment wouldn't see them.
  - Only times in one of §5's forms count, as `I204` reads them[^spec-readers]. A sign-off ahead of the clock, which `T004` names, or a `generated.at` or sign-off time that can't be compared, which `W101` names, gets the plain draft notice.
  - **When its text is the same, it names the cited sources the branch changed**, as [#154] asked, after any frontmatter keys that changed, as of [#490], so the person signing off knows to read both; a re-stamp with no text change usually follows a change to a cited file. One counts when it changed in a commit the merge base doesn't have, or uncommitted, the test `--changed` uses for the records citing a changed file.[^cited-sources] With no such source and no key that counts, it keeps saying only its frontmatter differs.
    - It names what changed without saying it caused the re-stamp, so check the record still holds against it, since a re-stamp's commit doesn't say why it was made.
    - Every change on the branch counts, even one a sign-off made on the branch already saw, and each file is named once. A committer time can't place a commit before a sign-off, since a merged branch keeps its own and a rebase resets them.
    - The finding lists the sources it names in `sources`, each with its path from the repo root, so the sign-off comment can link each one to its diff (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).
    - It reads the branch's commits rather than `T007`'s findings, which stop once the record is re-stamped, so `okf check` lists them on every run with a base branch, not only under `--changed`.
    - **Rejected, before [#154]:** naming the cited source `T007` reported. `T007` stops reporting it once the record is re-stamped, and the re-stamp's commit doesn't say why it was made, so `T001` can't tell a source change from any other re-stamp. Reading the branch's own changes answers the first point, and wording the clause as what changed, not why, the second.
    - **Deferred, before [#161]:** a reason stored with the re-stamp, such as an `okf touch --reason`, since where it would live is a choice the spec doesn't make.
  - **It quotes the reason a re-stamp gave**, as [#161] asked, which only the merge driver writes since [#366] took out `okf touch --reason`, after the clauses above: `it was re-stamped because "<why>"`, read from the record's `x-okf-restamp-reason`.[^trust-rules] So a re-stamp no cited source explains, such as one after a fact outside the repo changed, can still say why, in the text report, the JSON report's message, and the sign-off comment on the pull request.
    - It quotes the reason whatever the text did, since the person who re-stamped it chose to say why; a draft no one signed off yet gets the plain notice, which no reason changes.
    - Where the reason lives, and why a sign-off takes it out, is in [How okf new and okf touch stamp generated](new-and-touch.md).
- **`T002 verified-draft` warns about a draft with a current sign-off**, which `okf verify` would have set `stable`.
  - **Rejected:** any `verified` entry on a draft. A signed-off record that's edited goes back to `draft` and keeps its old entry, as AGENTS.md says, so that would flag every edit in progress.
- **`T003 generated-ahead` and `T004 verified-ahead` warn about a time later than now**, as a wrong time zone writes it, following [#77] and [#92]: no sign-off made now passes the first, and the second would hide every change until the clock passes it.
- **`T005 self-verified` warns about a current sign-off by the actor in `generated.by`**, so no one else has checked the record. It's a warning, not an error, while upstream issue 60 is open; an older sign-off by the same actor is history and isn't flagged.
- **`T006 unstamped-change` is the gate, and an error:** a record whose body or frontmatter changed since the base while a sign-off the base already held is still current, as when `generated.at` wasn't re-stamped.[^unstamped-change]
  - **The frontmatter counts as the body does**, as of 2026-12-16, as [#490] asked: OKF v0.3 §5.2 calls `generated.at` "the time of the last meaningful change to the content" and exempts only a trivial edit[^okf-spec], and a new `description` or a `sources` entry that names another file is neither. Before, either passed, and the record still read as signed off for text the person never saw.
    - **It's an error under `T006`, not a rule of its own**, as the owner picked: it's the same fault with the same fix, and a person who signed off a description is owed the same stop as for the body. The message names what changed.
      - **Rejected:** a warning, which fails only `--strict`, and a notice, which fails nothing: the record would still merge reading as signed off.
      - **Rejected:** a new code, `T009`, a second rule to explain for the same fault, fix and severity.
    - **Every key counts, apart from a short exempt list**, as the owner picked, so a key the spec adds, or a producer's own, counts with no edit here, and a missing exemption shows up as a failure to look at, never a silent pass[^content-keys]:
      - `generated`, `verified` and `x-okf-restamp-reason`, which a re-stamp and a sign-off write;
      - `status` between `draft`, `stable` and absent, which they move it between; to or from any other, such as `deprecated`, counts;
      - `tags`, which help a reader find the record (see [How okf new and okf touch stamp generated](new-and-touch.md));
      - `stale_after`, which `okf verify --stale-in` writes while another signer's sign-off still counts, and which §5.2 keeps apart: "Only `stale_after` (§5.5) decides freshness." So a date changed by hand passes too.
    - **Values are compared, never text**, as OKF reads them: quotes, layout, the order of the keys and of `sources`, and a null, an empty string or an empty list against none (§11.2) aren't changes, while an empty mapping is[^content-values]. Frontmatter whose meaning isn't clear, such as `1` beside `"1"` as keys, fails when its text changed, naming no key; `E002` fails one that doesn't parse.
    - **A path is compared by the file it names**, each side read from its own record's folder and bundle, and may follow a file that moved:
      - a record moved with a change is followed only when a stub names its new path, a shared sign-off pairs the two, or the old path is gone and the record at the new one holds the same body and counted keys, as `okf mv` leaves one no one signed off[^moved-records]. An old path merely gone is no proof, so a path repointed at an unrelated record counts;
      - a `sources` entry that follows its file's rename must be the old entry once the old path is put back in its `resource` and `title`; one that follows a module split may differ in its `id`, `resource` and `title` alone.
    - **A GitHub permalink re-pinned to another commit is link repair**, as the owner picked: the `resource` of a `sources` entry, a `/blob/` link with a full hash on both sides, to the same repo, file and anchor, with the entry's other fields unchanged (see [Which OKF spec okf-tools follows](spec-pin.md)). Whether the file says the same there is left to the person who re-pins it.
      - **Rejected:** counting it, which would send each record that cites the spec back for sign-off at every new pin, against what [#387] settled.
      - **Rejected:** passing only the spec's own repo and file, since okf-tools ships to repos whose pinned documents it can't know.
    - **Rejected before, until [#490]:** comparing the frontmatter at all, since "re-stamping and signing off change it themselves, and a key-by-key list of what counts as content would drift from the spec". The keys those commands write are the exempt list, and listing what's exempt, rather than what counts, is what keeps it from drifting.
    - **Rejected:** a short list of keys that count, such as `title`, `description` and `sources`, which misses `type`, the computation fields and any key the spec adds.
    - **Rejected:** exempting `x-` keys too, which would hide a change to one such as `x-acme-owner` that the person signed off.
    - **Rejected:** a list of keys to ignore in each repo's config, which no one has asked for, and which can be added later without breaking anyone.
    - **Rejected:** comparing the frontmatter's text, which would count quotes, order and layout.
    - A source's `usage_count` and `last_modified`, and `usage_window`, count, so a job that refreshes them on a signed-off record must re-stamp it.
  - **Where files went is read as one change, from the base to the working tree**, as of [#490], beside what `T007` and `T008` read, so a footnote or a `sources` entry that follows its file passes whatever the history's shape, such as on the merge commit GitHub makes for a pull request, or on a branch that merged `main` in[^branch-moves]. Before, `T006` failed there the rename fix `okf format` writes.
    - It's read only for a record whose content changed, so any other costs no git call. When git can't read it, `T006` still fails, and says to check first whether the change is only a path that follows its file.
    - `T007` and `T008` follow a file from the record's newest re-stamp or sign-off instead, since the base branch isn't when the record was last checked. `T006` passes a rename they follow too, such as one that landed on the base before the branch began and that the record follows only now.
    - **Known limitation:** that older rename still counts where `T007` and `T008` follow nothing, such as after two re-stamps that never saw each other. `T008` fails the pull request that renames a cited file, so the base rarely holds one.
  - Whether `generated.at` changed isn't what it checks: a re-stamp to a time before the sign-off, or a removed or unreadable `generated.at`, leaves the old sign-off current, and that's still an error.
  - The body is everything after the frontmatter, its line breaks compared as LF.
  - A sign-off made on the branch came after the change, so it covers it.
  - **The base is the record the sign-off came from, wherever it was**, as of [#434], since OKF v0.3 says `verified` "records who or what confirmed the content" (§5.2), which a path doesn't change[^okf-spec]. The record's own copy at its path on the base settles it when its body is the same, trivial edits aside, and, as of [#490], so is every frontmatter key that counts. Otherwise the base is searched for each Markdown file with the same sign-off, the same `by` at the same `at`: found by its time with one `git grep`, read in one `git cat-file --batch`, and confirmed by its frontmatter[^record-bases]. One counts when its content left its path on the branch: no file is there now, or one with another body or other counted keys, or, as of [#390], one with none of its sign-offs, such as the stub `okf mv --stub` leaves for a record with no body, whose own body is empty too, signed off since or not. Among those and the record's own copy, one with the same body and counted keys covers the record; with none, `T006` compares with one with the same body, and otherwise with the first, its own before the others.
    - So a record moved and edited fails, by `okf mv` or `git mv`, in one commit or two, committed or not, cut down to a line, moved with its bundle's folder, or with a new record or a stub at its old path; a plain move passes, and so do two records signed off together and swapped, which each failed before.
    - **One still at its path doesn't count**, since a shared sign-off doesn't make two records one: one `okf verify` signs many at one time, and §5.2 calls `at` only "a timestamp", so it may be a date alone[^okf-spec]. Counting it let a record edited to the body of another signed off with it pass, and failed a new record whose sign-off another's matched, such as one batch split across two pull requests.
    - Two limits follow. A record copied from one still at its path, keeping its sign-off, and then edited passes, as it did before. And a new record whose sign-off matches that of a record the branch also moved, edited or signed off again is compared with it, so it fails, which it didn't before, until it's re-stamped and signed off again.
    - A search git can't make, or a file it finds and can't read, such as one whose path has a line break, which `git cat-file --batch` can't name, skips each record that needed it, as a base copy git can't read does.
    - **Rejected:** letting a record's own copy decide whenever it holds the sign-off. New records would still be compared with unrelated ones, and two records signed off together and swapped would each fail.
  - **The same `by` reads an actor written with a name after it, `<scheme>:<id> (<name>)`, as its plain actor**, as of [#508], wherever `T006` and `T007` pair a sign-off across two copies of a record, as the owner chose: `T006`'s base match, the signer's latest current sign-off it judges by, and `T007`'s `[by, at]` pairs, read composed (NFC)[^trust-events][^source-rules].
    - So the commit `okf migrate-names` makes, which moves the name to `x-okf-display-name` and keeps each `at`, signs off and re-stamps nothing: a pending `T007` stays, and a later edit under the moved sign-off still fails `T006` (see [How okf migrate-names moves a signer's name out of their actor](migrate-names.md)).
    - Reading the old form as plain only ever pairs a sign-off with the one it was, so it never lets a sign-off made on the branch pass for an older one.
    - **Rejected:** comparing the actor as written, which read each moved sign-off as one made in the commit that moved it.
    - **Rejected:** git's rename pairing from the merge base, at 1% similarity. It found the issue's moves, but git pairs no rename for a record cut down to a line, or one whose old path holds a new file, sees none outside the bundles' folders, so not a renamed bundle folder, and pairs nothing past `diff.renameLimit`; a wrong pair, as in a chain of moves, hands a record another's base.
    - **Rejected:** that pairing hardened, with copies found, the whole repo diffed, no rename limit and each file read by its blob. A record cut down to a line still has no pair, and two records signed off together and swapped still each fail.
  - **A trivial edit isn't a change**, as of [#387]: OKF v0.3 §5.2 says "a trivial edit (format, whitespace, link repair) does not change `generated.at`"[^okf-spec], so a sign-off still covers the body after one. Each body is normalized, and the two compared exactly, by `isTrivialEdit`[^trivial-edit]:
    - link repair: each inline link's or image's target, as `listTargets` finds the ones `okf mv` and `okf migrate` rewrite, each link reference definition that starts a block, its target on its line or the next and its title, on its target's line or the next, kept as text, and the brackets around link text, so a link added around text already there, as `okf format` links an issue, is trivial too;
    - formatting: emphasis delimiters, apart from one alone between spaces or inside a word, backslash escapes and hard breaks, bullet markers, blockquote markers, setext headings read as `#` ones, thematic breaks and table rules read alike, and the spaces around a table's pipes;
    - whitespace: in prose, every run of it, line breaks included, reads as one space;
    - code keeps its characters: a fenced line, a blank one included, keeps the columns past its container's and its fence's own indentation, only its trailing whitespace dropped, an indented code line keeps the columns past its container's, such as a list item's content, so a list re-indented with its code still reads alike, and inline code only its whitespace collapsed.
    - **Where a block starts is read as CommonMark 0.31.2 reads it**, as of [#404], by `readBlockLines`[^markdown-blocks], which `listTargets` reads too, so what `okf mv` and `okf migrate` rewrite is what link repair drops[^commonmark]:
      - indented code is a line four or more columns past its container that doesn't continue a paragraph, with the blank lines between two such lines (§4.4), and keeps every character past the container's columns, a tab included; a list item's content starts after its marker and one to four columns of space, tabs read to their stops, or opens with code past five or more, so a nested item's continuation line is text (§5.2), and a footnote definition holds its lines four columns in, as GitHub reads one;
      - a block four or more columns past its container can't interrupt a paragraph, nor a list item that is empty or numbered other than 1, unless it sits outside the paragraph's list item, as a sibling does (§5.3);
      - a link reference definition can't interrupt a paragraph (§4.7), so it starts only on the first line, or after a blank line, a heading, a thematic break, a setext underline, code, an HTML block, an empty quote line or list item, a list item that is a definition, or another definition, its title included, which may escape its quote or span lines; a line inside a paragraph that only looks like one, such as `[a]: a.md` after a line of text or a footnote's, is text, which `okf mv` and `okf migrate` leave alone.
      - as of [#415], a fence opens inside a list item or a blockquote, read from the columns past its container, as Prettier writes one at `tabWidth: 4`, and closes when its container ends (§4.5), and a blockquote holds indented code past its `>` and one space[^markdown-containers][^markdown-leaves]; every other reader, such as `W115`, `okf format` and the spec checks, reads code the same way, through `maskCode`[^markdown-code].
      - as of [#439], an HTML block that starts with a comment, or with a tag CommonMark lists, such as `<div>`, interrupts a paragraph, and one that starts with a whole line of any other tag, such as `<span>`, doesn't (§4.6), nor right after a definition, which leaves its paragraph open (§4.7), though it does right after a GFM table's rows, as Prettier reads it; each ends when its container does, so `[a]: b.md` right after `> <div>` is a definition (§5.1)[^markdown-blocks][^markdown-leaves].
      - as of [#439], a definition's target or title is never read from a line that starts a block of its own, so `[a]:` before `> b.md` is text, and one on the line after its label is read by `W115`, `okf format`, `okf mv` and `okf migrate` alike, through `findReferences`[^spec-readers].
      - as of [#451], the rest of §4.6's HTML blocks are read too: one that starts with `<pre>`, `<script>`, `<style>` or `<textarea>` ends at a closing tag of any of them, not at a blank line, and one that starts with `<?`, `<!X` or `<![CDATA[` at its own `?>`, `>` or `]]>`[^markdown-html].
        - Their lines read as code, the one that ends each whole, since a page shows their text as written or not at all: every reader leaves a link or a `#N` in it alone, and `T006` counts a change to its spacing.
        - `<!x`, in lowercase, starts one too, as CommonMark 0.31.2 says, though GitHub showed it as text on 2026-12-15.
      - as of [#451], a table's delimiter row makes every line of its paragraph above it text, as GitHub showed on 2026-12-15, so a definition right above a one-column table's `| - |` is its heading, and so are the definitions right before that one. Only the paragraph's first delimiter row can start a table, even when its cells don't match the line above.
        - **Rejected:** Prettier's reading, which keeps the first of two such definitions, since GitHub is where records are read.
      - as of [#451], a footnote definition interrupts a paragraph or a table, as GitHub showed on 2026-12-15, so the lines four columns in under one are its own, even right after a line of text. The check that a footnote only follows its source, below, still asks for a blank line or another footnote before it.
      - **Known limitation:** a fence line ends an HTML block that starts with a tag, such as a fence right under `<details>` with no blank line, where CommonMark and GitHub show both as raw HTML.
        - It stays so, as of [#451], since the fence's text was written as code: reading on would have `W115`, `H014` and `okf mv` act on it, and take the rest of the record for a fence once a blank line inside it ended the block.
      - **Known limitation:** a `---` right under a definition, with no blank line, reads as a thematic break, where GitHub showed it, and the lines under it, as text on 2026-12-15, so a definition among those lines is still checked and rewritten.
      - **Known limitation:** a link reference definition after a `>` or a list marker, or indented four or more columns, as inside a list item whose content starts there, such as `-   Item` at `tabWidth: 4`, isn't read as one, by `W115` and `okf mv` alike, so neither checks nor rewrites its target.
    - Anything else counts: a word, a heading's level, an ordered list's numbers, a footnote that doesn't only follow its source, a second footnote reference right after a first, a link's title, a definition's title and an autolink's URL, which shows as text.
    - **A footnote that only follows its source is link repair too**, as of 2026-12-15, as [#436] asked: OKF v0.3 §5.1 calls the label "the join key into `sources`"[^okf-spec], so one that follows the code to the entry that cites it now repairs that join. Each such edit is undone, then the two bodies compared as above, so anything else still counts.[^footnote-follow]
      - It follows a source only where `T007` and `T008`, below, already say the code is the same, or, as of [#490], where the branch read as one change does, above: to the path git renamed the file to, or to a module a split moved its declarations to.
      - A claim's label may become the new entry's only when every claim that used the old label moves with it. Nothing says which claim of a shared label rests on the code that moved, so moving one of them counts.
      - A definition may change only in the path it names whole, as `okf format` rewrites a `title` (see [What okf check --fix fixes, and how it writes](fixes.md)). One added for the new label must be the old label's, with only that path rewritten. The old one may then go, as it may when the new label already had that same definition, so none of its words leave a signed-off record unnoticed.
      - **Known limitation:** a definition that names a file at the repo's root alone, such as `LICENSE`, can't follow a rename, since its name could be a word of prose.
      - **Known limitation:** a split, or a module's rename with its imports changed, is followed only once it's committed, so it counts until then.
      - **Rejected:** any `sources` id, as a link pointed at any file passes. A claim could then move to a source that never held its code, under a sign-off that read another.
      - **Rejected:** a new definition that repeats its entry's `title`, though 294 of the 354 in this repo's two bundles did on 2026-12-15, code spans and a final period aside. The words would be new to the sign-off, and a pull request's diff would be the only place a person saw them.
      - **Rejected:** ignoring definitions, since a consumer doesn't "parse the footnote text" (§5.1)[^okf-spec]. A person reads it, and some hold claims of their own.
    - Tried on 2026-12-14 against every record in this repo's two bundles: Prettier's re-wrap at 40 and 20 columns with `proseWrap: "always"`, and at 80 with `proseWrap: "never"`, all read as trivial, and so did a set of bodies holding indented code in lists, tabs, nested items and definitions inside paragraphs. Tried on 2026-12-14 after [#415]: at `tabWidth: 4`, Prettier's re-indent of `tags-layout.md`, with a fence inside a list item, reads as trivial with `embeddedLanguageFormatting: "off"`; with `"auto"`, Prettier also re-indents the YAML inside the fence, which changes the code and so reads as a change. Tried on 2026-12-13: `*` bullets and `__` strong rewritten by Prettier, and `+` bullets with CRLF line endings, all read as trivial.
    - **Known limitation:** a link target pointed at another file reads as a repair, since the check can't tell the two apart without resolving both.
    - **Rejected, in [#404]:** keeping `okf mv`'s rewrite of a definition-shaped line inside a paragraph and dropping its target as link repair. A re-wrap that moves a line such as `[#92]: no` to a line's start would then drop `no` on one side only, and CommonMark reads such a line as text, not a link.
    - **Rejected, in [#404]:** reading indented code in `maskCode` for every reader, such as `W115` and `okf format`, in the same change: a wider change, left to [#415], with fences inside list items and code inside blockquotes, which [#415] then made.
    - **Rejected:** the exact comparison it made before [#387], which failed a whitespace-only or link-only edit under a sign-off, and every record `okf migrate --write` or `okf mv` repaired a link in, against §5.2.
    - **Rejected:** whitespace alone, which leaves out link repair, the edit `okf mv`, `okf migrate` and `okf format` make.
    - **Rejected:** comparing Markdown syntax trees from a parser such as remark, a new dependency for the same verdicts on the edits the tools make.
    - **Rejected:** dropping every whitespace character, which would read `no thing` and `nothing` alike.
    - **Rejected:** dropping every `*` and `_`, and every line that looks like a link reference definition, which read `snake_case` and `snakecase` alike, and dropped a re-wrapped line such as `[#92]: no` mid-paragraph.
- **`T007 source-changed` notes when a file in the repo that `sources` cites changed since the record was last written or signed off**, as [#52] asked, so a record written from code shows when the code moved on.
  - A `resource` counts when it resolves by §6's rules[^okf-spec] to a path in the repo, a folder included, even outside the bundle: a record about code cites the code. Only the path's git history, whether it exists, and, for a module or a workflow an unseen commit changed, its text at two commits, and the text of the modules a name a module imports moved between, are read, the text from git's objects, never the file on disk, which §6 keeps a consumer from reading outside the bundle.[^import-only]
    - Whether the path exists, for `T008`, and whether it has uncommitted changes, for `T007`, are read from the working tree, as of 2026-12-14: a deliberate difference from §6, since `okf check` checks records against the code beside them as the repo's own tool, not as a consumer of a bundle it was handed (see [Which repo files a decision record cites in sources](record-sources.md), [#389]).
  - A URL is skipped, and so is a value with a space, which §6 has a path percent-encode, so it's a scope descriptor.
  - A commit counts when it isn't in the history of any commit that re-stamped or signed off the record, changing its `generated` or adding or renewing a `verified` entry, being neither one of them nor an ancestor of one[^check-history], as [#140] and [#144] asked: what the record was built on, not when either commit landed.
    - **Rejected:** the committer time, which [#136] had chosen. A rebase resets it, so a source's commit made before the record's re-stamp in a later commit read as newer than the re-stamp and warned falsely, failing `--strict`; and `git log` on a path leaves out a merge that took the path from one side, so a branch's commit made before the re-stamp and merged after it read as seen.
    - **Rejected:** the author time. A rebase or a cherry-pick keeps it, so a commit written before the record was re-stamped but landed after it read as already seen, and the record never warned about a change it never saw.
    - **Rejected:** counting a commit when either its ancestry or its time says it's new. The time alone is what warned after a rebase, so it still would.
    - A commit that re-stamped the record too is in its history, so it doesn't count, as a squash-merged pull request that re-stamps the record changes both in one commit.
    - An edit that neither changes `generated` nor adds or renews a `verified` entry doesn't count as having seen anything: a change to `tags` alone, which keeps `generated` as it was, an `okf format` or `okf migrate` rewrite, or a merge that only took one side's re-stamp or kept both sides'. The two are compared by what they mean[^source-rules], at each commit and each of its parents, so a change of layout or key order isn't a re-stamp.[^record-restamps]
      - A merge counts only when it wrote a stamp of its own: a `generated` that differs from every parent's, or a sign-off no parent held, as of [#496]. Before, one that kept both sides' sign-offs differed from each parent, so it counted as a check, and hid a change to a cited file that neither sign-off saw.
        - Two sign-offs of the same text still stand after a merge (see [How okf merge-driver merges a record](merge-driver.md)): only a change to a cited file is noted.
        - Each parent's record is read at whichever path it had there, so a merge of a branch that moved the record isn't a re-stamp.[^record-restamps]
        - A stamp written in a merge counts when a side never had the record, as when a branch that adds one merges `main`: that side is left out. When a side had it once and holds it at no path its history leads to, the merge doesn't count, since that side may have written the stamp.[^record-restamps]
      - **Known limitation:** a change to a cited file that either sign-off saw isn't noted, so when each side edited a different file and signed off, neither edit is. When both edited the same file, the merge that combined the edits is noted.
      - A stamp another branch gave the record at its old path counts too, as of [#496], when one branch moved the record and the two were merged. The record's own history follows the move, so it never meets the commit that wrote that stamp.[^moved-stamps]
        - It's looked for only when `HEAD` holds a `generated` or a sign-off no commit in the record's own history wrote, among the commits at the old path that neither come before the move nor after it, so a later file there, such as a stub, is never mixed in, and a stamp the merge didn't keep doesn't count.
        - `okf diff` doesn't read it: it shows what changed along the record's own history.
      - **Known limitation:** a branch that moved the record and signed it off, merged so the record is back at its old path, or at a third path the other branch moved it to, loses that sign-off from the record's history, so a change it saw is noted again until the next one. It only ever notes too much. Following a record's other path back through a merge would change what `okf diff` reads too.
    - A sign-off only taken out doesn't count either, as [#262] asked, such as one `okf verify --revoke` removes, since no one read the record against its sources to take it out: a change the record was noted for stays noted.[^record-restamps]
      - `verified` is read as its entries' `by` and `at` pairs, compared as text, a bare mapping as one entry and one missing either as none[^source-rules], so a commit counts when it holds a pair no parent held: a new signer's sign-off, or a signer's renewed one. The order of the entries, their form, and a pair written twice don't matter.
      - **Rejected:** comparing each signer's latest sign-off. Taking out the newer of a signer's two would leave the older one as their latest, which differs, so a hand-written revocation would still count.
      - **Rejected:** comparing the newest of `generated.at` and every sign-off. Revoking the newest sign-off lowers it, which differs too, and requiring it to rise would stop counting a change to `generated.by` alone.
      - **Known limitation:** the commit that made the revoked sign-off still counts, as it did when it was made, so a change to a source before it stays seen after the revocation; only a change after it warns. Telling which sign-off commits a later revocation undid would mean reading every later version of the record for each.
      - **Known limitation:** a pair put back, such as by a `git revert` of a revocation, or an `at` rewritten by hand to an older time, counts as a sign-off, since a pair the parent lacks is what's compared, not its time.
    - A commit whose parent held frontmatter that can't be read doesn't count, so repairing a broken frontmatter isn't a re-stamp.[^record-restamps]
    - A commit that added the record counts, unless it moved it there, as [#274] asked for a move with no change, [#448] for one with a change, and [#435] for one that left a stub: the record's history is followed back across each move to the path it had before, and the move is judged against the record as it was there, so it's neither a re-stamp nor a change, and a source change from before it still warns after it.[^record-lineage]
      - Any commit in the record's history at a path that moved it there is followed, not only the oldest, so a record moved away and back keeps the history it had at the other path; the path it came from is read from that commit's parent on, so a later file at the old path is never mixed in.
      - A move git's index holds, as an uncommitted `git mv` leaves it, with an edit on top or not, even onto a path `HEAD` holds a stub at, is followed to the path it came from in `HEAD`, through the same diff from `HEAD` to the working tree that the renamed sources use, and the record's uncommitted stamp is judged against `HEAD`'s text there.
      - Git pairs a move with no change, by the same exact pairing as for a renamed source, `--find-renames=100%`. It never pairs one with a change, as an `okf mv` that rewrites the record's own links makes, nor one that left a stub, so for those the other Markdown files the same commit deleted or changed are read for the record it came from.[^record-arrivals]
        - That's one whose content left its path and that held one of the record's sign-offs, the same `by` at the same `at`, as `T006` finds the base record. When either of the two was never signed off, it's one a stub replaced, whose `superseded_by` names the record (§5.4), with the same `generated`.[^okf-spec][^record-origin]
        - One `okf verify` signs many records off at one time, so several are told apart by the stub, then by the same body, `generated` and title. The one left counts only when one of those agrees and its content may have gone to the record: the stub names it, the bodies are the same, or its sign-off left its path too.[^record-origin]
        - When that doesn't settle it, no record is credited: `T007` counts the commit as before, and `okf diff` shows the whole record (see [What a re-verification shows as changed](sign-off-diff.md)).
        - A path that held another record before the commit, with another title, body and sign-offs, is read the same way, so each of two records swapped with an edit is followed.
        - **Rejected:** following `superseded_by` alone. §5.4 gives it to a record replaced by a new one too, whose sign-off says nothing about the new one.[^okf-spec]
        - **Rejected:** the search `T006` makes of the base branch, one `git grep` for the sign-off's time, at each commit instead. It costs a search of the whole repo for each commit, and the commit's own changes name every file a record could have moved from.
      - The renamed-source test reads the record as its newest re-stamp or sign-off held it, at the path it had then; a record moved into its bundle from outside it since then counts as before, since a path from the bundle root would resolve from another bundle's.
      - **Known limitation:** the commit that brought the record there still counts for a move in a merge, one git wasn't told of with `git mv` or `git add`, a copy whose original a later commit deleted, a record never signed off that moved with a change and no stub, and an edited record put where another with the same title was. `T006` fails an edited record in each of these under a sign-off the base held.
      - **Known limitation:** git pairs files by content alone, so two records with the same bytes moved in one commit may each take the other's history.
      - **Rejected:** `git log --follow` on each record, rejected for sources below for the same reasons: one path per call, renames guessed by similarity, and a history simplified differently at a merge.
      - **Rejected:** git's default similarity for the record's own renames. Judging a commit by its stamp alone would let an edited move through, but a guessed pair could hand one record another's history, such as two written in the same second with the same `generated`. The sign-off and the stub find an edited move with no guess.
    - **Rejected:** counting any commit that changed the record, which [#140] chose. It couldn't tell an edit that checked the sources from one that didn't, so a tags-only commit hid a change the clock rule before it had warned about.
    - **Rejected:** `git log -G` on the `generated` and `verified` lines. A line pattern misses a change inside a flow mapping or one entry of a sign-off list, and matches a body line, so each commit's frontmatter is parsed instead, read for every record in one `git cat-file --batch`[^git-blobs][^restamp-commits].
  - Uncommitted changes to the path count, unless the record has an uncommitted re-stamp or sign-off too: its `generated` in the working tree differs from `HEAD`'s, or its `verified` holds an entry `HEAD`'s doesn't, read by what they mean[^source-rules], by the same test as a commit against its parents[^record-restamps], so a stamp that can't be read on either side isn't one.
    - **Known limitation ([#160]):** during an uncommitted merge, the working tree is tested against `HEAD` alone, so a merge that only takes the other side's re-stamp counts as an uncommitted re-stamp, and a source change it would warn about once committed stays hidden until then. CI checks commits, so it never sees this state. A cherry-pick or a rebase stopped at a conflict agrees with its commit, since each replays the re-stamp onto `HEAD` as a commit with one parent.
    - **Rejected:** testing the working tree against `HEAD` and every `MERGE_HEAD` commit, but reading the history from `HEAD` alone. Tried on [#160]: a merge of a branch that re-stamped its record then warned until committed, since the other side's re-stamps and source commits looked unseen or uncommitted.
    - **Rejected:** judging the uncommitted merge as the commit it will become, by reading each path's history from `HEAD` and the merge heads, and counting a path as changed only when it differs from every parent. It reworks the history reads for a state that lasts only until the merge is committed, and that CI never checks.
  - While it does, such as after an `okf touch` not committed yet, a commit counts only when it's also later than both `generated.at` and the latest sign-off, to the whole second, by its committer time[^git-history], since git can't say what the record saw; a record no commit re-stamped or signed off, such as one git has no commits of, is judged by that time alone.
    - An uncommitted edit that changes neither, such as an `okf format` fix or a change to `tags` alone, is judged as its commit will be, so it neither hides a source change nor brings back the clock ([#151]).
    - **Rejected:** counting any uncommitted edit to the record, as before [#151]. Between an `okf format` and its commit, the warning about a stale source went away, and it came back once the fix was committed.
  - A JavaScript or TypeScript file that the unseen commits changed only in its layout and where its named imports come from doesn't count, as [#225] and [#311] asked, so a module move doesn't send every record citing a caller back to draft: [#200]'s split of `src/options.ts` changed nine files' imports alone, and 15 records were re-stamped for it. A module moved or renamed whole skips, and so, as of 2026-12-14, as [#411] asked, does a split into modules that hold the same declarations, as below.[^import-only]
    - Two versions are compared with each `import … from` that brings in names taken out, found by es-module-lexer, with the semicolon and whitespace after it.[^import-split]
    - What's left is compared without its layout, as of 2026-12-10, as [#311] asked, so a formatter's change doesn't send every record citing a file back for sign-off: [#69]'s lint rules changed blank lines and import lines in 106 cited files, and 32 records with unchanged text were re-stamped.[^code-layout]
      - Each version is read as tokens by js-tokens: indentation, spaces between tokens, blank lines and trailing whitespace drop out.
      - A comment is compared by its words, as of 2026-12-15, as [#457] asked, so one wrapped onto more lines doesn't count and one with a changed word does: [#456] wrapped long comments, and 25 signed-off records were noted for that alone.
        - Its whitespace and line breaks read as one space, a list's and a paragraph's included, and the `*` that opens each line of a block comment drops out when every line after the first has it.
        - Line comments on lines of their own, one under another, read as one. One after code isn't joined to the line below, which may describe the code under it, so wrapping it still counts.
        - An `@example` in a code span and the same line in a `ts` code block read the same, since a long one is moved into a code block to wrap it, as [#456] did by hand; without it, 13 of the 25 records would still be noted, and with it one is, whose cited example also gained a comma. The line breaks in any other code block count.
        - A comment a tool may read as a directive, such as `@ts-ignore`, `@jsx`, `eslint-disable`, `prettier-ignore`, `v8 ignore`, `#region` or `/// <reference`, keeps its line breaks and each `*`, and is never joined to another, since ESLint misses a directive after a `*` and TypeScript reads one by its line. It's told by its joined words, read the same on both sides, so a wrap that turns one on or off counts.
          - **Known limitation:** the directives are a list in `src/code-layout.ts`, so wrapping one it doesn't hold isn't noted.
        - Which kind a comment is, `//`, `/*` or `/**`, still counts.
        - **Rejected:** leaving comments out. A record can rest on what a comment says.
        - **Rejected:** keeping a list's or a tag's line breaks. It needs a Markdown and TSDoc reader, and a block comment with no `*` already read them as a space; TypeScript reads a tag such as `@deprecated` in the middle of a line too.
        - **Known limitation:** a `*` that opens every line after the first is read as the comment's frame even when it's a word, such as a multiplication in commented-out code, so taking it out isn't noted.
      - Whether a line break stands between two tokens still counts, since automatic semicolon insertion reads it, so `return` with its value on the next line counts, and so does a call rewrapped across lines. A block comment holding a line break counts as one, so wrapping it between `return` and its value counts.
      - Strings, template literal text and regexes are compared exactly, since their whitespace is what the code holds.
      - js-tokens never fails, and reads JavaScript, not TypeScript, so a version holding a token it couldn't close, or a regex it read where TypeScript may have a division, is compared exactly: after a non-null `!`, or a run of them, that follows an operand, or after a type's closing `}`, `>`, `>>` or `>>>`, as in `x as A<1> / n`. A `!` after a keyword such as `return` or `typeof` is a logical not, so a regex after it is read as one, unless the keyword is a property's name, as in `o.in!`.
      - A property test transpiles each change it calls layout only with TypeScript, comments left out, and expects the same code.
      - **Rejected:** ignoring every line break. `return` then its value on the next line returns nothing, and a line starting with `(` can call the line above.
      - **Rejected:** ignoring a line break only next to a bracket or a comma, so a rewrap passes. It spared no more of [#69]'s records, and Prettier's rewrap adds a trailing comma, a token, so most rewraps would still count.
      - **Rejected:** blank lines or whitespace as plain text, for any file. A blank line in a template literal, a Markdown list or a YAML block scalar changes what it holds, and it would have spared 1 of [#69]'s 32 records.
      - **Rejected:** TypeScript's own scanner. It's exact, but would ship a 20 MB package to read layout.
    - In a history with no merge, the versions are the record's newest re-stamp or sign-off and `HEAD`, so a squash merge and a change made and reverted are judged by what the file holds, not by which commits touched it.
      - When that comparison doesn't clear a file, each commit since the newest re-stamp that changed it is compared with its parent too, with every module a name moved between read at those two commits, as a history with a merge is, so a later edit to the moved code, such as an `if` added, notes only the records citing that code, not every caller's, as the owner chose on [#411]; the file skips when every such commit does.
      - **Rejected:** judging a moved name only at the newest re-stamp and `HEAD`. It was simplest, but any later edit to the moved code noted every caller's record, though the same edit made in place never did.
    - With a merge, each commit that changed the file outside the history of every re-stamp is compared with every one of its parents instead, since the newest re-stamp isn't the only one the record's text was written against: a branch that re-stamped the record after changing the file, merged keeping the other side's newer stamp, would otherwise let a later commit put the file back to what that newer stamp saw, unnoticed.
    - Those commits are listed with `git log --full-history`[^git-history], since a plain `git log` on a path drops a merge that took the file from one side, and with it a merge that threw away a change a re-stamp saw.
    - The names those imports bind must match too, each local name to the same imported name, as a type or a value, with the same import attributes, so only the module a name comes from may change. An import line alone can point a name at other code, such as `import { sortDesc as sort }` in place of `import { sortAsc as sort }`, or a new import that hides a global the code already calls; both still count.
    - Kept, so they still count: a side-effect import, which runs code; an `export … from` re-export, which changes what the module exports; and a dynamic `import()`, which is code.
    - Each run of imports leaves a placeholder in what's compared, so an import moved into the code counts, since it can change where a semicolon is inserted, while imports moved or split within a run don't.
    - The modules imported must run in the same order, side-effect imports, re-exports and phase imports included, once each moved module takes the old one's place, since a module's top-level code runs when it's first imported, so a module dropped or reordered counts.[^import-order] A module of inert declarations, by the rule below, runs nothing as it loads, so the order reads through it, as the modules it loads in turn, at each commit: a split's new module stands where the old one stood, and a package the split leaves where nothing loads it counts, as the owner chose in [#411]'s review.
    - A name marked `type` in braces and one in an `import type` count as the same, as of 2026-12-10, as [#311] asked: whether the module loads is read from the order above, which leaves out an `import type` whose names are read, since it's erased. So merging an `import type` into a value import from the same module skips, which [#69]'s lint rules did in most of its files, while an `import type` made `import { type X }` alone, which now loads its module, counts.
      - A type-only line kept in what's compared, such as `export type … from`, `import type x = require()` or one with a comment among its names, keeps its module in the order, so a change to it counts.
      - Before [#311], an `import type` set where its module ran in the order, so merging it into a later value import read as a reorder; with layout alone, 1 of [#69]'s 32 records would have skipped, and with both import changes, 14.
    - A name whose module changed counts unless both modules are named by relative paths, resolved as TypeScript does, from `./a.js` to `./a.ts` and from a folder to its `index.ts`, each to one file, and the module it comes from now is the old module moved whole: the same text apart from its layout and where its imports come from, the same names bound, and every import naming the same file, resolved from each module's own folder, in the same order, with no dynamic `import()` or `import.meta`.[^moved-code] A package or an import alias can't be followed, so a name moved between them counts.
    - A name may also move within a group of modules that holds the same declarations at both commits, split differently, as of 2026-12-14, as [#411] asked: [#407]'s split of `src/check-engine.ts` past the 600-line rule noted 44 records for one commit, and with this, 10, each citing a file that commit really changed, one changed before it, or one whose imports really load in another order, as [#429] found: `src/index.ts` now loads `yaml` after `cli.ts`, and `src/house-rules.ts` no longer loads `format.ts`, which runs code as it loads, and loads `luxon` later.[^moved-groups]
      - The names moved between two commits join the modules they moved between into groups, each taking in the modules its modules import that are new, and, when that fails, those that changed too, such as one a split took a type out of, up to 32 modules, so an edit to one group's modules doesn't cost another group its names.[^group-closure]
      - Every module of the group must be whole top-level declarations, each with the comments before it, and nothing else: no statement, side-effect import, re-export, `export default` or `var`, since the code it runs or exports can't be followed.[^module-chunks]
      - Each declaration must be inert, running no code as its module loads, so moving it or loading its module in another order changes nothing a caller sees: a function, a type or an interface, or a `const`, `let`, enum or class with no call, `new`, `await` or tagged template outside a function's, arrow's or method's body, no static block, and one name to a `const` or `let`.[^load-effects] A class field's call fails it too, though it runs only when the class is built.
      - Every declaration at the earlier commit must be found exactly once at the later one, and nothing else, as the same tokens apart from layout, its doc comment included, as the owner chose on [#411]; `export` may be added to one, since a private helper moved out must be exported to be used, but not taken off.[^moved-split]
      - Every name a declaration uses must mean the same where it went: the same declaration of the group, the same name imported from the same file, or nothing the module declares or imports, so a name that now means another module's own helper counts.
      - A module's first comment is left out when it's a block comment with no pragma, such as an `@` tag, `eslint` or a `/*!` license, and either its imports follow it or the module has none and it isn't a `/**` doc comment, since a new module gets its own header; so is the order of the declarations, since a linter may sort the ones a split moves, and inert declarations run nothing in any order.
      - **Known limitation:** a getter, a coercion such as `${a}`, and a spread can run code an inert declaration doesn't show.
      - A module that already held code counts as a split's module too, with no condition on its folder, as the owner chose on [#411]: [#407] moved a module a folder away.
      - **Known limitation:** a path in a string, such as a `require()`, a `vi.mock()` path or `__dirname`, in a declaration moved to another folder names another file unseen, as for a moved module below.
      - **Rejected:** comparing a moved name's own declaration alone. A helper the moved code calls could change in the old module unseen, and telling its free names from a property's needs a parser this package doesn't have.
      - **Rejected:** a share of the old text found, such as 90 percent. A changed line in the rest can make a claim wrong, and no threshold is principled.
      - **Rejected:** counting a module's header comment. No real split passes, since each new module needs its own.
      - **Rejected:** an agent judging whether a change matters. It would keep a person's sign-off for code no person read (OKF v0.3 §5.3), give an answer that isn't deterministic, and need a model and a key in every repo's CI.
      - A record citing the split module itself is judged by the split rule below, since its own text changed.
    - **Rejected:** comparing the modules a line at a time as a set. The fresh review on PR [#239] showed it passed a line dropped, such as a guard, and lines recombined into other code, and ignored the moved module's own imports.
    - An import whose names it can't read, such as one with a comment among them, stays in what's compared, so a change to it counts.
    - It still counts for any file that isn't `.ts`, `.mts`, `.cts`, `.js`, `.mjs` or `.cjs`, a file the lexer can't parse in either version, a record no commit re-stamped or signed off, and a file with uncommitted changes, so `okf check` on a reformat not yet committed reports it until it is.
      - YAML, Markdown, JSON and every other file keep the exact rule, since indentation and blank lines carry meaning in YAML and Markdown, apart from the action pins of a workflow, as below.
    - The versions are read in one `git cat-file --batch`, and only for a path an unseen commit changed[^git-blobs]; with no uncommitted changes, `HEAD` holds what the working tree does. The modules a name moved between are read in one more `git cat-file --batch` a round, only when a name moved, and so, at both commits, is each module an inert one loads, up to 8 rounds, so both sides' orders are read through the same modules; as of 2026-12-14, [#407]'s split needed one.[^module-loads]
    - It skips the finding entirely, rather than reporting it at a lower severity: a finding only a sign-off clears would show on every run until the record's next real change, and teach people to stop reading the output. Gerrit carries a vote forward on a trivial rebase, and GitHub keeps an approval while the diff is unchanged, each by proving a narrow kind of change mechanically.
    - **Known limitation:** JSX in a `.js`, `.mjs` or `.cjs` file is read as code, so a change to the whitespace in its text, which renders, reads as layout.
    - **Known limitations that report a change when they needn't:** a call or a list rewrapped across lines; a file with a byte order mark, whose imports es-module-lexer doesn't find; a template literal's line endings changed from CRLF to LF; an import added below other code; a split whose modules hold anything but whole declarations, or whose commit also changed the moved code, such as a magic number pulled into a `const`, which needs a parser to prove the same; a split across more than 32 modules; the same file named two ways, such as `./a.js` and `./a.ts`; and, in a history with a merge, a merge commit that brought in a change only the other side's re-stamp saw, which also keeps a branch forked before the record's last change and merged with a merge commit from skipping.
    - **Known limitation:** a record whose claims are about imports, such as [How okf-tools lays out its commands](command-layout.md), doesn't hear about an import-only change. The PR that makes one is a layout change and edits that record itself, as [#200] did.
    - **Rejected:** a re-stamp that keeps a sign-off. A sign-off is current only when it's later than `generated`, so it would need a new field naming the commits to ignore, which a squash merge gives new hashes; and it would have the agent declare that a change doesn't affect a record, which is the person's call.
    - **Rejected:** a list of commits to ignore, like `.git-blame-ignore-revs`. A squash merge gives every commit a new hash on the default branch, so a list written on the branch names commits that never land.
    - **Rejected:** `git diff -I '<regex>'`. It ships nothing, but a pattern such as `from "` matches ordinary code too, and each import form needs its own pattern.
    - **Rejected:** a lower-severity finding, for the reason above.
  - A workflow under `.github/workflows/`, or an `action.yml` or `action.yaml` in any folder, whose only change is an action's pin moved within its major version doesn't count either, as of 2027-01-01, as [#577] asked: Renovate ([#68]) can move the pins every week, and as of 2026-12-28, 18 of the 58 decision records cited a workflow file.[^action-pins]
    - It's always on, with no setting, and holds for every record, one about the pins themselves included, such as [How okf-tools pins its actions](action-pins.md), as the owner chose on [#577].
    - The two texts compared are the ones a module's are, above, so a bump made and reverted doesn't count, and neither do two bumps in a row, while a major bump under a later minor one does.[^import-only]
    - Every line that differs must be a job's or a step's own `uses`, found by parsing both versions as YAML, with the same action, quotes and text before it, and nothing after it but a comment. Any other change to the file counts, one in the same commit included: an action added, removed or swapped, an input, or a `uses:` line in a script's text. So does a pin moved but not yet committed, as for a module.
    - **A new major still counts**, as the owner chose on [#577]. The major is read from the pin, never guessed, so a pin it can't be read from on either side counts:
      - a full commit SHA's version is its comment, which must be a version alone, `# vX.Y.Z`, or `# <name>@<version>` with the same name on both sides, the two forms in [How okf-tools pins its actions](action-pins.md);
      - a tag such as `@v7` or `@v7.0.1` is its own version, and its comment must stay the same, since it says something else, such as a linter's directive;
      - a branch, a short SHA, an image's digest, a prerelease, or a SHA with no comment or a longer one gives no version;
      - another SHA under the same `X.Y.Z` counts, since the tag was moved or the comment wasn't updated.
    - **A 0.x minor bump counts**, as a new major does, by the rule npm's caret range uses, the left-most number that isn't zero: `0.2.0` to `0.2.1` doesn't count, and `0.2.0` to `0.3.0` and `0.0.3` to `0.0.4` do. SemVer promises nothing within 0.x, and a 0.x package puts a breaking change in a minor, as this repo does. A comment of `v0` or `v0.0` alone counts, since it leaves the number that matters out.
    - A change in how the action is pinned counts: a SHA changed to a tag or back, since a tag can be moved, and a tag changed to one with more or fewer numbers, such as `@v7.0.1` to `@v7`, since a major's tag moves with each release.
    - **Known limitation:** the comment is trusted, so a SHA that isn't the version its comment gives passes, as it does in review. Checking it would need the network.
    - **Known limitation:** a record citing a folder, such as `.github/workflows`, and a workflow renamed with its pin moved are still noted.
    - **Rejected:** a setting to turn it off, which a repo would need only for records about its pins, and those say how actions are pinned, not which patch each is on.
    - **Rejected:** comparing the parsed YAML alone. It leaves comments out, which is where a SHA's version is.
    - **Rejected:** comparing the lines alone. A `uses:` line in a script that writes a workflow would pass.
  - A file git renamed with no change, from a path the record cited at its newest re-stamp or sign-off, doesn't count either, as [#242] asked, so a rename doesn't send a record back for sign-off once `sources` names the new path.[^renamed-sources]
    - The newest re-stamp or sign-off is diffed against `HEAD`, and `HEAD` against the working tree, each with `git diff --find-renames=100%`, which pairs a deleted file with an added one only when their content is the same, and the two are chained, so the file at the new path holds what the record last saw at the old one, whichever commits moved it.[^git-renames]
      - A rename to `HEAD` counts when the working tree touches neither path, or renamed the new path again whole; one in the working tree counts when nothing to `HEAD` touched either path; anything else counts as before.
      - `HEAD` is read once, as a hash, so a `HEAD` that moves partway can't pair one diff with another's snapshot.
      - **Rejected:** diffing each re-stamp against the working tree, as [#242] first did. That diff reads every tracked file's state, about 1.4 milliseconds per thousand files, as measured for [#260] on 2026-12-06, so a 100,000-file repo paid about 140 milliseconds for each re-stamp, on every check until its records were re-stamped, while a diff between two commits there took 12.
      - **Rejected:** chaining each re-stamp to the next, as [#260] first suggested. It saves the same scan, but needs the re-stamps in commit order and a link for each, where diffing each to `HEAD` costs about the same, since a diff between commits skips every folder whose tree didn't change.
      - **Rejected:** diffing each re-stamp against the index with `--cached`. It's cheap, but misses a renamed file's unstaged edit, so it could call a changed file a rename with no change.
    - The old path must be one the record cited at that re-stamp or sign-off, read from the record as that commit holds it, so pointing `sources` at a renamed file by hand, from a path the record never cited, still counts.
    - A rename with any change still counts, as does one git wasn't told of with `git mv` or `git add`, whose new path is untracked, and one in a record no commit re-stamped or signed off.
    - **In a history with a merge, the newest re-stamp or sign-off is the one that has every other in its history**, as of [#496], found with `git merge-base --independent`, never by date.[^last-stamp] Moved and split modules below use it too. Before, one merge commit anywhere in a repo's history, however old, turned all of this off.
      - What counts is what the file held when the record was last checked and what it holds now, not which commits or merges came between.
      - It's used only while `HEAD` still rests on it: `HEAD` has its `generated`, and no sign-off it lacks. A merge resolved by hand can put an older stamp back, or drop the newest sign-off, and the record then no longer claims that last check.[^restamp-commits]
      - When no one re-stamp has all the others, or `HEAD` doesn't rest on it, nothing is followed and a rename counts.
      - Of 187 merged pull requests in this repo that changed code, each put behind a merge on 2026-12-16, 46 were judged differently than on a linear history before this, and none with it.
      - **Known limitation:** two re-stamps that never saw each other, merged by hand or with both sign-offs kept, follow nothing until the next re-stamp or sign-off, even when both saw the same code.
        - **Rejected:** following a file where every such re-stamp agrees. It costs a diff for each, and rules for combining two answers about one file, and cleared 133 false notices in 1,000 random histories against 128. It can be added later without undoing anything.
      - **Known limitation:** once the newest sign-off is revoked, a rename counts, where a linear history follows it, since it looks the same as a merge that dropped the sign-off.
      - **Rejected:** using that one re-stamp whether or not `HEAD` rests on it. It hid a real change in five kinds of merge, each reproduced.
      - **Rejected:** the newest re-stamp by date. It hid a real change in 4 of 1,000 random histories.
      - **Rejected:** `T006`'s reading, one change from the base to the working tree. A file that changed on the base after the record's sign-off and was then renamed on the branch would read as a plain rename, and `okf status`, `okf verify` and a check on `main` have no base.
      - **Rejected:** following each commit along the merged history. It has to decide what a merge that changed a file itself means, reports a change the merge dropped, and costs a diff for each commit and parent.
    - **Known limitation:** git pairs files by content alone, so a cited file deleted while an unrelated file with the same bytes is added reads as its rename, and when several match, git picks the pair. The text the record last saw is still the text at the new path, so its claims about the file hold, and the fix shows the new path in the pull request's diff for a reviewer to read.
    - **Known limitation:** a rename counts as before when one of the two diffs touches a path the other's pair needs, even where one diff from the re-stamp would pair it, as found by a fuzz of 900 random histories on 2026-12-06: a rename committed and then any uncommitted change to its new path, its mode alone included; a mode change committed and then an uncommitted `git mv`; a copy committed and then its original deleted, uncommitted; a file deleted before `HEAD` that a file added in the working tree copies; a path added with other content before `HEAD` and changed to match since; or a file changed in a commit and changed back while it moved. Each misses a rename, never claims one.
    - **Known limitation:** a rename that changes only a name's case, on a file system that ignores case, as macOS does by default, leaves the old path still found, so it counts as before.
    - Each old path is matched by `toPathKey`, as git on macOS composes the names it prints while a record may spell one decomposed.
    - **Rejected:** only a new phrase in the re-stamp exceptions, so a person could point `sources` at the new path without a re-stamp. `T007` would then report the new path, since the commit that added it isn't in the record's history, so the exception alone would leave the record reported until its next sign-off.
    - **Rejected:** following renames with `git log --follow`. It follows one path at a time, so it can't read every cited path in the one `git log` the rules share, and it guesses at every rename by similarity, where only an exact rename, or a module's move judged whole as below, can't change a claim.
    - **Rejected:** following a folder cited whole. A folder renamed is one rename per file, which git pairs file by file, so a folder whose files went to several places has no one new path; a folder that's gone still fails `T008` as it always did.
  - A JavaScript or TypeScript module git renamed with no change but its layout and where its imports come from, as a move to another folder leaves it with its relative imports rewritten, doesn't count either, as [#263] asked, so a module's move sends no record citing it back for sign-off, as the import-only skip spares its callers.[^moved-sources]
    - Only a record the exact diffs leave with a cited module unexplained, gone or with no file at its newest re-stamp or sign-off, while a path it cited then is gone, reads it, and only when a commit lies between that re-stamp and `HEAD`: one more `git diff --find-renames=1% --diff-filter=R` from the re-stamp to `HEAD`, shared by the records it re-stamped.[^git-renames]
    - git only proposes the pairs. Each one from a path the record cited then, module to module, is kept only when `isMovedModule` holds between the module at the re-stamp and at `HEAD`, the test the import-only skip uses for a moved name's module: the same text with named imports taken out, apart from its layout, the same names bound, and every import naming the same file, each resolved from its own path.[^moved-code]
    - The kept pairs are chained with the diff from `HEAD` to the working tree as an exact rename is, so a later `git mv` of the new path is followed, and any other uncommitted change to either path counts as before; a move made only in the working tree counts as before too.
    - `T008` says the module was moved, with no change but its layout and where its imports come from, and `okf format` cites it there as it does an exact rename, keeping `generated` and `status`.
    - Any other file keeps the exact rule, since only a module's layout and imports are read apart from what it says.
    - A probe on 2026-12-09 scored a module of two imports and one line of code 33% once moved a folder deeper, and one of eight imports 9%, so the diff pairs at 1%.
      - **Rejected:** git's default similarity of 50%, which misses those modules.
      - **Rejected:** pairing each deleted module with every added one by their text with imports taken out. It needs no threshold, but reads every added module in the diff, where git proposes one pair for each deleted file in the same diff.
    - The diff names each module path the exact diff from the re-stamp to `HEAD` touched, as a literal pathspec, so git scores no other file, however many the branch moved; with no module touched, it doesn't run, and when the paths don't fit on git's command line, it diffs every file instead.
      - **Rejected:** a glob pathspec such as `*.ts`. okf-tools runs git with `--literal-pathspecs`, so a glob matches nothing.
    - **Known limitation:** `isMovedModule` reads static imports only, so a `require()`, a `vi.mock()` path or `__dirname` left as it was in a moved module names another file unseen; an exact rename carries the same risk.
    - **Known limitation:** past `diff.renameLimit`, git pairs nothing by similarity and warns on stderr, so the module counts as before.
    - **Known limitation:** a module moved while the modules it imports moved too names other files, so it counts as before, as does one moved with a shim left at its old path, which git reads as a change and an addition.
  - A JavaScript or TypeScript module a split moved declarations into or out of doesn't count either, once the record follows it, as of 2026-12-14, as [#428] asked: [#407]'s and [#410]'s splits left every record citing the split module noted, however its `sources` were pointed at the code's new module.[^split-sources]
    - Every module the record cites now counts as seen when each declaration it holds at `HEAD` was, unchanged, in a module the record cited at its newest re-stamp or sign-off, and, for one it cited then too, when each declaration it held then is in a module the record cites now. So the record cites nothing its sign-off didn't read, and keeps a module a split shrank only beside every module its code went to.
    - Each module is judged by its own declarations, not its group as a whole: a declaration is unchanged when it has the same tokens apart from layout and each name it uses means the same, by the tests for a moved name above.[^split-trace] So a later edit to one module of a split notes that module, and another only when it uses the declaration that changed. Code it already imported from another file isn't followed, so an edit there notes that file alone, as with no split.
      - **Rejected:** judging the group as a whole, as a moved name's is. The first version did, and round 1 of [#428]'s review showed a later edit to `a.ts` noting `b.ts` again, even for a record that no longer cited `a.ts`; a record left unfixed by the split's own pull request would then need a sign-off for code it doesn't cite.
      - **Rejected:** judging the split commit by commit, as the import-only skip does. It reads every module of the group at each commit, and still notes `b.ts` when one commit both splits and edits.
    - The inert rule isn't asked: it protects what a caller sees run as it loads, while a record rests on what the code says. [#410]'s split holds a `new Set([…])`, which isn't inert, and passes only without it. A `const` or `let` of several names still fails its module, since only its first name is read.[^module-chunks]
    - A group joins the modules a declaration moved between. When a declaration left every module the record cites, each module changed since the re-stamp or sign-off is searched for it, since nothing the record cites need import the new one.[^split-groups]
    - For any other split module, `T007` names the modules its declarations went to that the record doesn't cite yet, and `T008` names them all when the split deleted it, each from the repo root.[^source-rules][^source-messages]
    - A probe on 2026-12-14 put a fabricated record before each of [#407]'s and [#410]'s splits, then pointed its source at one new module, or at every one: none was noted, where each was before.
    - **Known limitation:** a claim pointed at the wrong module of the same split keeps its sign-off, its footnote moved or not, and so does one about a header comment the split changed, since headers aren't compared. `T007` works at file level, and the pull request's diff shows a reviewer the new path.
    - **Known limitation:** it counts as before under an uncommitted re-stamp, as a rename does, and for a module that has uncommitted changes, holds a moved declaration the split also edited, or whose code went to a module with uncommitted changes or anything but whole declarations.
    - **Rejected:** judging the declarations each footnoted claim names. None of the seven claims the two splits' records footnote names a declaration, so it would find nothing to judge.
    - **Rejected:** counting any module of the group as seen. A module that already held code can join one, so code the record never read would count as read.
    - **Rejected:** asking the record to cite exactly the code it did. [#410]'s record would cite four modules for one claim about tags.
    - **Rejected:** `okf format` writing the new path. Which module a claim rests on is the person's call, and a module moved whole is followed already.
  - **It's a notice, not a warning, so `--strict` doesn't fail on it**, as [#366] chose: it works at file level, so a change that leaves the record true is still noted, and judging the prose is the person's, at sign-off, or the review skill's audit mode.[^source-rules]
    - OKF v0.3 §5.2[^okf-spec] makes `generated.at` "the time of the last meaningful change to the content", and says a person "can confirm facts again without a new generation". A cited file's change changes none of the record's text, so what answers it is a new sign-off, never a re-stamp.
    - Before [#366] it was a warning, and `okf touch` was the only way to clear one, so an agent re-stamped every record whose cited file changed, sending its sign-off back to draft with no change to read; [#200] re-stamped 15 records that way, and [#69] 32.
    - **`okf verify` signs such a record off again**, naming each change before it does: a signed-off record `T007` reports counts as needing a sign-off, `--changed` and the prompts add each signed-off record that cites a file the branch changed, and a run that names records reads `T007` only when one of them is already signed off.[^source-changes] The renewal replaces the signer's own `at`, as any renewal does, and keeps `generated` and `status`, so the commit that makes it is a sign-off, which clears the finding once committed.
      - A cited file's uncommitted changes don't count for it, since no sign-off commit clears them, so every run would sign the record off again; once the file is committed, the record is signed off again for that commit.
        - As of 2026-12-15, `okf verify` and `okf status` run `T007` on each cited file as `HEAD` holds it, so a commit under an uncommitted or staged edit still counts, even when the edit puts the file back as the sign-off saw it, and a reformat, rename or split `T007` skips is still skipped under one ([#445]).[^check-history][^source-changes] A cited path gone from the working tree stays `T008`'s.
        - **Rejected:** dropping the finding for uncommitted changes, as before [#445]. `T007` names only a path's newest change, so the edit hid the commit under it.
        - **Rejected:** leaving uncommitted changes out of the list of changes alone, as `okf status` did since [#437]. A reformat or rename isn't recognized in a file with uncommitted changes, so one `T007` skips read as a change.
        - Under `--changed`, an uncommitted edit still counts as the branch changing the file, as it does for `okf check --changed`, so a record whose cited file changed in a commit the base already has is signed off again once the branch edits that file.
      - A draft the branch didn't touch stays out of `--changed`, as before, so a branch that only changes a cited file never gives a record its first sign-off.
    - Only a sign-off clears it: `okf touch` is for a record whose text changed, and takes no `--reason` since [#366] (see [How okf new and okf touch stamp generated](new-and-touch.md)).
    - **Known limitation:** a record that cites another record is noted again when that record is signed off, since the sign-off is a commit to the cited file; signing it off again is the answer, as for any other change. None of this repo's records cite a record.
    - **Rejected:** keeping it a warning and having `okf verify` clear it. `--strict` would still fail a pull request until its owner signs off records the pull request never edited, which is the push to re-stamp [#366] removes.
    - **Rejected:** a new trust state for `okf status`, such as `source-changed`, beside `changed`. It would change `okf status --format json`'s values, which programs read; `okf verify` says why in its line for each record instead.
  - A `generated.at` or sign-off later than now doesn't count, as `T003` and `T004` warn, so it can't hide a source change until the clock passes it.
  - **Rejected:** comparing `sources[].last_modified`. It's the source's own recency signal, written by hand, and goes stale the same way.
- **`T008 source-gone` fails a cited path that git history has but the working tree doesn't**, as when the cited file was deleted or moved. A path git never had is skipped, since it may be a scope descriptor without a space, or knowledge not written yet.
  - When git renamed the file with no change, by the test `T007` uses above, it names the new path, written as a `resource` relative to the record's folder, or from the bundle root when the old one was and the new path is in the bundle, keeping a `#` or `?` suffix, and says `okf format` cites it there, keeping `generated` and `status`, only when the fix would make every rename of the record, since it refuses the whole record when it refuses one (see [What okf check --fix fixes, and how it writes](fixes.md)).[^cited-sources][^source-rules][^source-messages]
    - A new path with any character other than a letter, a digit, `_`, `-`, `.` or `/` is named from the repo root instead, to cite by hand, since it would need a percent escape or YAML quotes.
  - It stays an error until `sources` names the new path, since the record still cites a file that's gone.
  - **Rejected:** rewriting the record's body links to the file, which `W115` reports, in the same pass. `T008` judges `sources` alone, and as of [#387] a link repair keeps `generated` anyway, so a body link is fixed by hand or, for a record, by [#214]'s `okf mv`.
- **The `v0.2` fallback that tries a path from the bundle root is not applied** to `sources`, as [#52] didn't ask for it; `/` resolves from the bundle root either way.
- **The base is the merge base with the ref `okf verify --changed` diffs against**, as [What a record counts as changed against](base-ref.md) says; with none, such as a repo with no `main` or remote, uncommitted changes are compared with `HEAD`[^git].
- **The gate runs on every `okf check`**, over the files changed since the base, so a hook catches the change before a pull request does.
- **`--changed` reports only on the files changed since the base branch**, a bundle-wide rule's findings included, and on the records whose `sources` cite a path changed on the branch, by a commit the base doesn't have or uncommitted changes, and counts only those as checked. Without a base to diff against, it says so on stderr, in every format, and reports on uncommitted changes alone, so a shallow CI checkout under `--changed` isn't silently a pass; plain `okf check` prints nothing, and the README says to fetch the base in CI.
- **A changed file whose base copy git can't read is skipped**, which fails the run, as a file that can't be read does. A history git can't read, a record's or a cited path's, such as a path in a submodule, is said on stderr and leaves the source rules without it, and so is a record whose commits git can't place[^check-history], which the source rules then skip; neither fails the run, since the record's other rules don't need it.
- **Deciding who may verify stays guidance**, in `okf guide` and the agent block, not a rule.

## Why

- §5.3 already says which sign-offs count, so the rules apply it rather than inventing a stricter test, and the `I204` code lines up with upstream's own checker.
- A notice by default keeps drafts visible without failing repos that merge them on purpose; `block` is there for those that don't.
- The gate catches the one failure the trust model can't see on its own: an edit that leaves a sign-off looking current.

## Consequences

- Adding a trust rule is another entry in `buildTrustRules`, or `SOURCE_RULES` for one on `sources`, with the next `T` code.
- `okf check` reads every cited path's history, and each citing record's, in one `git status` and one `git log`, which name each commit's changed files, with a `git rev-list` to rule out a merge first, and one `git cat-file --batch` that reads each citing record's frontmatter at its commits and their parents: four git calls however many files a bundle cites, and a fifth, a `git rev-list` on a branch with a base, listing the branch's commits for `T001` and `--changed`, as of 2026-11-27.
  - As of 2026-12-03, a record that cites a path gone from the working tree, or one with a change that's unseen or uncommitted, adds one `git cat-file --batch`, shared by every such record, that reads each at its newest re-stamp or sign-off with those cited files; a record citing a gone path, or one with no file there then, as a rename's new path has, adds one `git rev-parse` and one `git diff` from `HEAD` to the working tree, shared by every record, and one `git diff` from each such newest re-stamp to `HEAD` but `HEAD` itself, shared by the records it re-stamped, as of 2026-12-06 ([#260]).[^renamed-sources]
  - As of 2026-12-09, a record left with a cited module unexplained by the exact diffs adds one `git diff` by similarity from its newest re-stamp to `HEAD`, shared by the records it re-stamped, and every such record one `git cat-file --batch` of the modules paired, only when there's a pair ([#263]).[^moved-sources]
  - As of 2026-12-08, one more `git log --no-walk` lists what the commits of every citing record's history changed, with the renames with no change paired, and each round of moves found adds one more `git log --no-walk` and, as of 2026-12-25, one `git log` of every path they came from, with a `git rev-list` to rule out a merge first when there are two or more; in a history with a merge, it's one `git log` for each move ([#563])[^file-commits]; a record with uncommitted changes reads the diff from `HEAD` to the working tree the renamed sources share, once a check ([#274]).[^record-lineage]
  - As of 2026-12-15, each such round adds up to two `git cat-file --batch` calls: one that reads each record on both sides of the commits that touched another record too, and one that reads those other files for each record a commit brought to its path ([#435], [#448]). On this repo, `okf check` took 2.0 seconds with them and 1.7 without.[^record-arrivals]
  - As of 2026-12-02, one more `git cat-file --batch` reads each cited JavaScript or TypeScript file, and as of 2027-01-01 each cited workflow, an unseen commit changed, at the record's newest re-stamp or sign-off and at `HEAD`, or with a merge at each such commit and its parents, and only when there is one, and another a round reads the modules a name moved between, only when one did; as of 2026-12-14, a file that comparison doesn't clear, in a history with no merge, is read again at each commit since that changed it and its parent.[^import-only]
  - With no merge, that `git log` lists every commit in the history's own order, so a source's commit is in a record's history when it comes no earlier than the record's newest commit, and placing it needs no more git.[^check-history]
  - In a history with a merge, it reads one `git status` and one `git log` for each path instead, since git simplifies history at a merge by every pathspec at once, and so could follow a parent that the path's own `git log` wouldn't.
    - It then places a source's commits with one `git rev-list` for each set of records re-stamped or signed off in the same commits, which reads about as many commits as landed since they last changed and takes the hashes on stdin, so no list of them outgrows a command line.[^check-history]
    - As of 2026-12-16, a record with two or more re-stamps or sign-offs that cites a path that's gone, or one with an unseen or uncommitted change, adds one `git merge-base --independent`, only in such a history, shared by the records re-stamped in the same commits. It takes the hashes as arguments, since git gives it no `--stdin`; when it fails, stderr says so and the record's renames count ([#496]).[^last-stamp]
    - As of 2026-12-16, a merge that wrote a stamp of its own on a record one side doesn't hold adds one `git rev-list --full-history` of the record's paths for that side, to tell whether it ever did; when it fails, stderr says so and the source rules skip the record ([#496]).[^record-restamps]
    - As of 2026-12-16, a record that moved, and whose stamp at `HEAD` no commit in its own history wrote, adds for each move one `git log --full-history` of its old path and one `git cat-file --batch`, one `git rev-list` for each stamp found there, and one to sort them by time; when one fails, stderr says so and the source rules skip the record ([#496]).[^moved-stamps]
- As of 2026-12-13, `okf verify` reads the same history to run `T007` on every prompted run and every `--yes --changed` run, and on a `--yes` run that names records only when one is already signed off, where before [#366] it read none.[^source-changes]
- When the pin moves, `I201` and `I204` move with `SPEC_RULES`; the `T` rules don't.

## Links

- [#45] — the trust rules and the gate, with the comment that tied them to OKF v0.3.
- [#44] — the engine they run on.
- [#52] — the rules on a record's `sources`.
- [#77] and [#92] — how times ahead of the clock are handled.
- [#136] — dating a source's change by its committer time.
- [#137] — reading every cited path's history in one `git log`.
- [#140] — judging a source's change by commit ancestry instead of a clock.
- [#144] — counting only a record's re-stamps and sign-offs as having seen its sources.
- [#146] — one notice that says why a draft needs signing off again, and review comments for drafts.
- [#151] — judging an uncommitted edit by whether it re-stamps the record, as its commit will be.
- [#154] — naming the cited sources the branch changed under a re-stamped draft.
- [#160] — the uncommitted merge left as a known limitation, and the two fixes tried.
- [#161] — a reason stored with the re-stamp, with `okf touch --reason`.
- [#200] — the split of `src/options.ts` by command, which re-stamped 15 records for import changes alone.
- [#203] — `T001`'s message reworded in the order things happened, and its facts carried in `draft`.
- [#225] — skipping a cited file that changed only in where its named imports come from, with the options rejected.
- [#239] — the PR that made the skip, whose reviews tightened it to a whole module moved.
- [#242] — following a cited file git renamed with no change, with the options rejected.
- [#214] — `okf mv`, which renames a record and fixes the links to it.
- [#387] — a trivial edit, formatting, whitespace or link repair, keeping a sign-off under `T006`, per OKF v0.3 §5.2.
- [#260] — the rename diffs, measured: the working tree is diffed once, and each re-stamp only against `HEAD`.
- [#262] — a sign-off only taken out, such as by `okf verify --revoke`, not counting as a sign-off for `T007`.
- [#274] — following a record's own renames with no change when reading its re-stamps and sign-offs for `T007`.
- [#263] — following a cited module moved with only its imports changed.
- [#69] — adopting jj-kit's lint rules, which re-stamped 32 records whose cited files changed only in layout and import lines.
- [#311] — skipping a cited module that changed only in its layout, and an `import type` merged into a value import.
- [#456] — wrapping this repo's long comments, after which 25 signed-off records were noted for that alone.
- [#457] — comparing a comment by its words, so a wrap doesn't count.
- [#329] — removing the review thread for each draft, so `T001`'s facts are laid out in the sign-off comment.
- [#379] — a `generated` with no `by` ignored, as OKF v0.3 §11.2 says.
- [#366] — `T007` as a notice that `okf verify` answers, never a re-stamp, as OKF v0.3 §5.2 defines `generated.at`.
- [#386] — every `verified` event counted, history included, to the millisecond, with the clock only in okf-tools' own rules.
- [#404] — indented code read as code, and a definition-shaped line inside a paragraph read as text, as CommonMark reads them, in the trivial-edit check and in what `okf mv` and `okf migrate` rewrite.
- [#415] — indented code, fences inside list items and code inside blockquotes read as code by every reader, such as `W115` and `okf format`, through one block reading, `readBlockLines`, so `W115` and `okf mv` read the same links.
- [#439] — HTML blocks that interrupt a paragraph and end with their container, and a definition's target on the line after its label, read as CommonMark reads them.
- [#451] — the rest of CommonMark's HTML blocks, a table's heading and a footnote right after text read as GitHub reads them, with a fence right under a tag left as it was.
- [#407] — the split of `src/check-engine.ts` whose 44 notices for one commit filed [#411].
- [#411] — a name moved within a group of modules that hold the same declarations, split differently, counted as import-only, and each commit judged alone when the whole history isn't.
- [#429] — the count of [#407]'s notices corrected to 10, with the two load-order changes that keep them.
- [#428] — a record kept signed off when its `sources` follow a module split to the modules that took its code.
- [#410] — the split of `src/frontmatter/format.ts` and `layout.ts`, which passes only without the inert rule.
- [#434] — `T006` judging a body against the base record its sign-off came from, wherever it was, so a record moved and edited fails and a swap of two records signed off together passes, and why a record still at its path doesn't count.
- [#390] — `okf mv --stub`, whose stub counts as the record having left its path.
- [#435] — following a record's history past a stub.
- [#448] — following a record moved and edited in one commit, which `okf diff` read as unchanged.
- [#436] — a footnote that follows its source through a split or a rename, read by `T006` as link repair.
- [#445] — a commit to a cited file signed off again under an uncommitted edit.
- [#437] — `okf status` listing as `renew` what `okf verify` signs off again.
- [#490] — `T006` judging the frontmatter as it does the body, following files in a history with a merge, and `T001` naming the keys that changed.
- [#491] — the `unsigned-not-draft` house rule, which `I204` gives way to.
- [#496] — following renamed, moved and split files in a history with a merge, and a merge that only combined two sides' stamps no longer counting as a check.
- [#389] — the v0.3 doc audit, which recorded the working-tree reads as a deliberate difference from §6.
- [#508] — reading an actor written with a name after it as its plain actor when `T006` and `T007` pair a sign-off, so `okf migrate-names` signs off and re-stamps nothing.
- [#563] — reading the paths a round of moves came from in one `git log`.
- [#577] — an action's pin moved within its major version not counting, with the owner's answers on a setting, records about pins and majors.
- [#68] — Renovate for this repo, whose weekly pin bumps would have noted every record citing a workflow.
- [How okf-check.yml shows drafts on a pull request](review-comments.md) — the reusable workflow's annotations, and its opt-in sign-off comment.

[^branch-moves]: `src/branch-moves.ts`, where the files a changed record names went on the branch.

[^cited-sources]: `src/cited-sources.ts`, the paths a record's sources cite.

[^content-keys]: `src/content-keys.ts`, which frontmatter keys say something else in two versions of a record.

[^content-values]: `src/content-values.ts`, a record's frontmatter as the values it says.

[^moved-records]: `src/moved-records.ts`, which records a changed record names moved with a change.

[^trust-events]: `src/trust-events.ts`, the sign-offs, change time and body the trust rules read.

[^unsigned-record]: `src/unsigned-record.ts`, the house rule `I204` gives way to.

[^unstamped-change]: `src/unstamped-change.ts`, `T006`, and the keys it names.

[^code-layout]: `src/code-layout.ts`, whether two versions of a module differ only in layout.

[^import-only]: `src/import-only.ts`, which cited files changed only in their layout and where their named imports come from, or only in action pins.

[^import-order]: `src/import-order.ts`, whether the modules a file loads still run in the same order.

[^action-pins]: `src/action-pins.ts`, whether two versions of a workflow differ only in action pins within a major version.

[^record-arrivals]: `src/record-arrivals.ts`, the commits that brought a record to its path, read for where it came from.

[^record-bases]: `src/record-bases.ts`, the base record each changed record's sign-off came from.

[^file-commits]: `src/file-commits.ts`, one `git log` for several files, or one each with a merge.

[^record-lineage]: `src/record-lineage.ts`, a record's commits followed back across its moves.

[^record-origin]: `src/record-origin.ts`, which record one that a commit moved came from.

[^renamed-sources]: `src/renamed-sources.ts`, which cited files git renamed with no change.

[^import-split]: `src/import-split.ts`, a module's named imports split from the rest of its text.

[^last-stamp]: `src/last-stamp.ts`, which re-stamp or sign-off a record's files are compared with after a merge.

[^moved-code]: `src/moved-code.ts`, whether a moved name's new module is its old module moved whole.

[^okf-spec]: The OKF v0.3 text okf-tools follows.

[^footnote-follow]: `src/footnote-follow.ts`, whether a body's footnotes only follow their sources.

[^frontmatter-read]: `src/frontmatter/read.ts`, `getTrustTier`, `isCurrentVerification` and `isStandingSignOff`.

[^validate-py]: The checker in the spec repo's `okf-generate` skill.

[^trust-rules]: `src/trust-rules.ts`, the trust rules.

[^trivial-edit]: `src/trivial-edit.ts`, whether two bodies differ only by a trivial edit.

[^markdown-blocks]: `src/markdown-blocks.ts`, where a body's blocks start, as CommonMark reads them.

[^markdown-containers]: `src/markdown-containers.ts`, the blockquotes and list items a line continues or opens.

[^markdown-html]: `src/markdown-html.ts`, the seven kinds of HTML block and what ends each.

[^markdown-leaves]: `src/markdown-leaves.ts`, the code, fences and definitions a line starts inside its containers.

[^markdown-code]: `src/markdown-code.ts`, the masks that blank a body's code for every reader.

[^commonmark]: The CommonMark specification, version 0.31.2, the version `readBlockLines` follows.

[^source-rules]: `src/source-rules.ts`, the rules on a record's sources.

[^source-messages]: `src/source-messages.ts`, what `T007` and `T008` say of a cited file.

[^source-changes]: `src/source-changes.ts`, the records `okf verify` signs off again for a cited file's change.

[^check-history]: `src/check-history.ts`, the history `okf check` reads for the source rules.

[^restamp-commits]: `src/restamp-commits.ts`, which commits re-stamped or signed off a record.

[^record-restamps]: `src/record-restamps.ts`, whether a commit re-stamped or signed off a record, against its parents.

[^moved-stamps]: `src/moved-stamps.ts`, the stamps another side of a merge wrote at a record's old path.

[^spec-rules]: `src/spec-rules.ts`, the rules the spec states.

[^spec-readers]: `src/spec-readers.ts`, the readers `okf check`'s rules share.

[^config]: `src/config.ts`, which reads the okf config, from `okf.config.json` or the `okf` key of `package.json`.

[^git]: `src/git.ts`, running git, its config and base ref, and commits.

[^git-blobs]: `src/git-blobs.ts`, a file's text at a commit, and its diff since.

[^git-history]: `src/git-history.ts`, the commits that changed a path.

[^git-renames]: `src/git-renames.ts`, the files renamed with no change, and the chain of two diffs.

[^moved-sources]: `src/moved-sources.ts`, which cited modules git moved with only their layout and imports changed.

[^moved-groups]: `src/moved-groups.ts`, which moved names still name the code they did.

[^module-loads]: `src/module-loads.ts`, what each module of inert declarations loads, at both commits.

[^module-chunks]: `src/module-chunks.ts`, a module read as whole top-level declarations.

[^load-effects]: `src/load-effects.ts`, whether a top-level declaration runs no code as its module loads.

[^group-closure]: `src/group-closure.ts`, the modules a split's group takes in before it's judged.

[^split-groups]: `src/split-groups.ts`, which of a record's modules a declaration moved between.

[^split-sources]: `src/split-sources.ts`, which cited modules a split changed and the record follows.

[^split-trace]: `src/split-trace.ts`, where each declaration of a group is, unchanged, at the other of two commits.

[^moved-split]: `src/moved-split.ts`, whether a group of modules holds the same declarations, split differently.

[#44]: https://github.com/jjloneman/okf-tools/issues/44
[#45]: https://github.com/jjloneman/okf-tools/issues/45
[#52]: https://github.com/jjloneman/okf-tools/issues/52
[#68]: https://github.com/jjloneman/okf-tools/issues/68
[#69]: https://github.com/jjloneman/okf-tools/issues/69
[#77]: https://github.com/jjloneman/okf-tools/issues/77
[#92]: https://github.com/jjloneman/okf-tools/issues/92
[#136]: https://github.com/jjloneman/okf-tools/issues/136
[#137]: https://github.com/jjloneman/okf-tools/issues/137
[#140]: https://github.com/jjloneman/okf-tools/issues/140
[#144]: https://github.com/jjloneman/okf-tools/issues/144
[#146]: https://github.com/jjloneman/okf-tools/issues/146
[#151]: https://github.com/jjloneman/okf-tools/issues/151
[#154]: https://github.com/jjloneman/okf-tools/issues/154
[#160]: https://github.com/jjloneman/okf-tools/issues/160
[#161]: https://github.com/jjloneman/okf-tools/issues/161
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#203]: https://github.com/jjloneman/okf-tools/issues/203
[#214]: https://github.com/jjloneman/okf-tools/issues/214
[#225]: https://github.com/jjloneman/okf-tools/issues/225
[#239]: https://github.com/jjloneman/okf-tools/pull/239
[#242]: https://github.com/jjloneman/okf-tools/issues/242
[#260]: https://github.com/jjloneman/okf-tools/issues/260
[#262]: https://github.com/jjloneman/okf-tools/issues/262
[#263]: https://github.com/jjloneman/okf-tools/issues/263
[#274]: https://github.com/jjloneman/okf-tools/issues/274
[#311]: https://github.com/jjloneman/okf-tools/issues/311
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#366]: https://github.com/jjloneman/okf-tools/issues/366
[#379]: https://github.com/jjloneman/okf-tools/issues/379
[#386]: https://github.com/jjloneman/okf-tools/issues/386
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#389]: https://github.com/jjloneman/okf-tools/issues/389
[#390]: https://github.com/jjloneman/okf-tools/issues/390
[#404]: https://github.com/jjloneman/okf-tools/issues/404
[#407]: https://github.com/jjloneman/okf-tools/issues/407
[#410]: https://github.com/jjloneman/okf-tools/pull/410
[#411]: https://github.com/jjloneman/okf-tools/issues/411
[#415]: https://github.com/jjloneman/okf-tools/issues/415
[#428]: https://github.com/jjloneman/okf-tools/issues/428
[#429]: https://github.com/jjloneman/okf-tools/issues/429
[#434]: https://github.com/jjloneman/okf-tools/issues/434
[#435]: https://github.com/jjloneman/okf-tools/issues/435
[#436]: https://github.com/jjloneman/okf-tools/issues/436
[#437]: https://github.com/jjloneman/okf-tools/issues/437
[#439]: https://github.com/jjloneman/okf-tools/issues/439
[#445]: https://github.com/jjloneman/okf-tools/issues/445
[#448]: https://github.com/jjloneman/okf-tools/issues/448
[#451]: https://github.com/jjloneman/okf-tools/issues/451
[#456]: https://github.com/jjloneman/okf-tools/pull/456
[#457]: https://github.com/jjloneman/okf-tools/issues/457
[#490]: https://github.com/jjloneman/okf-tools/issues/490
[#491]: https://github.com/jjloneman/okf-tools/issues/491
[#496]: https://github.com/jjloneman/okf-tools/issues/496
[#508]: https://github.com/jjloneman/okf-tools/issues/508
[#563]: https://github.com/jjloneman/okf-tools/issues/563
[#577]: https://github.com/jjloneman/okf-tools/issues/577
