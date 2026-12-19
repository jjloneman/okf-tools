---
type: Decision
title: "How okf-verify writes and commits records"
description: "Edits only an allowlist of layouts, appending a new verified event and keeping earlier ones as history, on one line or as a block mapping as okf.style asks, never through a symlink; all or nothing; each record is re-read just before writing and the time re-stamped at confirmation, a commit git would refuse writes nothing, a failed write rolls back the others, the commit names only the verified files, and the config when it saves a display name asked for, and is unstaged if rejected, and it never pushes or skips hooks."
tags:
  - commits
  - encoding
  - frontmatter
  - git
  - okf-verify
  - refusals
  - rollback
  - safety
  - symlinks
  - yaml
sources:
  - id: apply
    resource: ../../src/apply.ts
    title: src/apply.ts, which writes and commits sign-offs
  - id: event-layout
    resource: ../../src/frontmatter/event-layout.ts
    title: src/frontmatter/event-layout.ts, how a new event is laid out and measured
  - id: frontmatter-edit
    resource: ../../src/frontmatter/edit.ts
    title: src/frontmatter/edit.ts, verifyRecord's position-based edits
  - id: frontmatter-fence
    resource: ../../src/frontmatter/fence.ts
    title: src/frontmatter/fence.ts, the frontmatter sliced out between its fences by position
  - id: frontmatter-fields
    resource: ../../src/frontmatter/fields.ts
    title: src/frontmatter/fields.ts, which takes out a re-stamp's reason
  - id: frontmatter-layout
    resource: ../../src/frontmatter/layout.ts
    title: src/frontmatter/layout.ts, the allowlist of editable layouts
  - id: frontmatter-meaning
    resource: ../../src/frontmatter/meaning.ts
    title: src/frontmatter/meaning.ts, the checks that an edit keeps its meaning
  - id: frontmatter-position
    resource: ../../src/frontmatter/position.ts
    title: src/frontmatter/position.ts, the positions the edits share
  - id: frontmatter-read
    resource: ../../src/frontmatter/read.ts
    title: src/frontmatter/read.ts, the field reads
  - id: frontmatter-shared
    resource: ../../src/frontmatter/shared.ts
    title: src/frontmatter/shared.ts, the failsafe-schema parse and the anchor finder
  - id: frontmatter-sign-off
    resource: ../../src/frontmatter/sign-off.ts
    title: src/frontmatter/sign-off.ts, the sign-off and its listing check
  - id: frontmatter-values
    resource: ../../src/frontmatter/values.ts
    title: src/frontmatter/values.ts, the null and absent-value reads
  - id: git
    resource: ../../src/git.ts
    title: src/git.ts, running git, its config and base ref, and commits
  - id: git-blobs
    resource: ../../src/git-blobs.ts
    title: src/git-blobs.ts, a file's text at a commit, and its diff since
  - id: git-paths
    resource: ../../src/git-paths.ts
    title: src/git-paths.ts, the working tree and index reads
  - id: records
    resource: ../../src/records.ts
    title: src/records.ts, the sign-off edits
  - id: repo
    resource: ../../src/repo.ts
    title: src/repo.ts, loading records
  - id: repo-paths
    resource: ../../src/repo-paths.ts
    title: src/repo-paths.ts, resolving bundles and record paths
  - id: repo-write
    resource: ../../src/repo-write.ts
    title: src/repo-write.ts, writing records
  - id: uncommitted-sign-offs
    resource: ../../src/uncommitted-sign-offs.ts
    title: src/uncommitted-sign-offs.ts, the sign-offs on disk that HEAD doesn't hold
  - id: verified-append
    resource: ../../src/frontmatter/verified-append.ts
    title: src/frontmatter/verified-append.ts, the edits that append an event in any layout
  - id: verified-edit
    resource: ../../src/frontmatter/verified-edit.ts
    title: src/frontmatter/verified-edit.ts, the edits that append or renew the signer's verified event
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-19T02:05:33Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T21:43:51Z" }
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T20:03:29Z" }
  - { by: "human:jjloneman", at: "2026-12-15T16:28:35Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:23:05Z" }
  - { by: "human:jjloneman", at: "2026-12-19T03:00:18Z" }
---

# How okf-verify writes and commits records

Between listing records and committing them, the interactive mode waits on a person, and either mode can hit a hook or a disk error. Each step guards against leaving a record half-verified or sweeping other work into the commit.

## Decision

As of 2026-11-11, from `src/apply.ts`[^apply], `src/frontmatter/edit.ts`[^frontmatter-edit], `meaning.ts`[^frontmatter-meaning], `layout.ts`[^frontmatter-layout], `read.ts`[^frontmatter-read], `shared.ts`[^frontmatter-shared], `position.ts`[^frontmatter-position], `fence.ts`[^frontmatter-fence], `src/git.ts`[^git], `src/git-blobs.ts`[^git-blobs], `src/git-paths.ts`[^git-paths], `src/repo.ts`[^repo], `src/repo-paths.ts`[^repo-paths], and `src/repo-write.ts`[^repo-write]:

- **Targeted edits, never a YAML round-trip:** `status: draft` becomes `stable` (any other status is left alone), and the signer's `verified` entry is added or renewed. Nothing else in the record is reformatted.
  - As of 2026-11-12, fields are read with the `yaml` package's failsafe schema, and an edit replaces only the characters it changes, at the positions the parser reports.
    - As of 2026-12-13, keys are compared by YAML 1.2's core schema, as `okf check` judges `E007` ([#382]; see [How okf check numbers, ranks and reports its rules](check-rules.md)), so a key spelled twice, such as `~` beside `null`, `True` beside `true`, or two equal collection keys, is a key given twice, refused as invalid YAML. A tag outside the core schema, such as `!!binary` or `!!timestamp`, leaves its value as text, rather than a buffer or a date, for the reads; the edits refuse it, as below.[^frontmatter-shared]
  - Frontmatter that isn't valid YAML is refused, since where its fields end can't be known.
  - As of 2026-11-12, an edit is also refused when its result doesn't parse to the original plus the intended changes (`draft` made `stable`, the signer's entry added or renewed), so a layout the edits get wrong is refused rather than written with a different meaning.
  - As of 2026-11-12, only an allowlist of `status` and `verified` layouts is edited, listed in the README; any other is refused with a reason naming the field, for a hand edit. Refused: an anchor, alias, or tag on a `draft` status, `verified`, an entry, any entry's `by`, or the signer's `at`; a value spread over several lines; a quoted or `?` `status` or `verified` key; a `verified` holding a single value; and a signer's name holding a character no actor may, such as a line break, a bidirectional override, or half of a surrogate pair (see [Which actors can sign a record](actor.md)).
  - Also refused, anywhere in the frontmatter, before any edit is planned: a carriage return that doesn't end a line (YAML 1.2 reads it as a line break, the parser as text); an alias whose anchor isn't set before it; an anchor set a second time; a tag YAML 1.2's core schema can't read, such as `!foo` or `!!int abc`, which `okf check` reports as `E002` ([#382]); and two keys that mean the same, such as an alias key repeating another, or `1` beside `"1"`, two keys to the core schema that the meaning check, reading them as text, would take for one.[^frontmatter-meaning]
  - As of 2026-11-28, an anchor set a second time, such as `title: &t A` above `description: &t B`, is refused before any edit ([#177]), so `okf verify`, `okf touch`, `okf deprecate` and `okf check --fix` never write to a record `okf check` fails as `E002` ([#169]; see [How okf check numbers, ranks and reports its rules](check-rules.md)). YAML 1.2 allows it and the yaml package reads it, but PyYAML refuses it, so upstream's `validate.py` fails the record.[^frontmatter-meaning]
    - It's refused as `unsupportedLayout`, as an alias whose anchor isn't set before it is: the frontmatter is valid YAML 1.2, and needs a hand edit. No `REFUSAL_KINDS` value is added, so the change is a patch.
      - **Rejected:** a new kind, such as `repeatedAnchor`. A new value widens the exported `RefusalKind` union, so a library caller's exhaustive `switch` over it, ending in a `never` check, stops compiling: a breaking change, which 0.x releases as a minor, for a refusal the caller handles as it does any other hand edit.
      - **Rejected:** `invalidYaml`, which says the frontmatter isn't valid YAML, though YAML 1.2 and the yaml package read it.
    - `okf check` and the edits find it with one finder, `findRepeatedAnchor` in `src/frontmatter/shared.ts`, beside `findUnresolvedAlias`, each in its own walk.[^frontmatter-shared]
      - **Rejected:** one walk that finds both, with a set of the anchors seen so far. It would return a union each caller takes apart again, to save one walk over a frontmatter of a few dozen nodes, and the alias check resolves each alias with the yaml package's own lookup, which a shared set would replace.
  - As of 2026-12-18, a `verified` event or list written as a flow collection over several lines is edited too, as Prettier wraps one past 80 columns, so a signer whose one-line event Prettier wrapped can sign the record again, as [#503] asked; a flow collection spread over several lines was refused before.[^frontmatter-layout]
    - Renewing such an event writes only its `at`, and its display name (see [How a display name is shown beside a signer](display-names.md)), keeping a comment inside it.
    - In a flow list over several lines, a new event goes on a line of its own at the last item's indent, after a comma, keeping a trailing comma; `--revoke` takes out each of the signer's events with its whole lines, and refuses one that shares a line with another, for a hand edit.[^verified-append]
      - **Rejected:** collapsing the list onto one line, which rewrites other people's events (§4) and leaves a line Prettier wraps again.
    - A bare flow mapping over several lines becomes a `-` list as a bare block mapping does, its later lines indented under the new `-`; one opening on the key's line, `verified: {` then lines, which Prettier never writes, is handled the same way rather than refused, as the issue left open.
      - **Rejected:** keeping that one shape refused, which needed a refusal of its own for a layout the same indent shift already writes correctly.
  - A null `by` names nobody, so it never counts as the signer's entry.
  - As of 2026-11-28, a sign-off also takes out `x-okf-restamp-reason`, the reason a re-stamp gave, such as the merge driver's, with its whole line, and keeps every other byte, so an old reason never outlives its review (issue [#161]; see [How okf new and okf touch stamp generated](new-and-touch.md)). A reason it can't take out alone, such as one in a flow mapping or with an anchor or tag before its key, is refused when the records are listed, as any other layout is; an uncommitted sign-off still counts as one when `HEAD`'s copy held a reason.[^records][^frontmatter-sign-off][^frontmatter-fields][^apply]
  - As of 2026-11-25, when the signer has several entries, the one with the latest readable `at` is the one judged and renewed, the first of any that tie, or the first entry when none reads; the reads judge the state by the same entry, so the sign-off always clears it (issue [#32]).
- **Every sign-off kept as history:** as of 2026-12-13, a sign-off after a change appends a new `verified` event and keeps the signer's earlier ones, as OKF v0.3 §5.3 keeps them ("Earlier events stay in the file as history"), following the owner's choice in issue [#386].[^verified-edit]
  - The signer's latest event is renewed in place instead when nothing changed since it: its `at` is at or after `generated.at`, to the millisecond; or `generated.at` is missing or can't be read; or the event has no `at`, or one that can't be read. A record gains one line per change, not per sign-off.
    - **Rejected:** appending on every sign-off, which adds a line per re-run with nothing new to say.
    - **Rejected:** renewing in place and keeping the history nowhere, as before; a bundle shipped as a tarball or zip (§3) has no git log to recover it from.
  - The choice reads only the text, never the clock, so a sign-off redone later, as a re-run redoes one left on disk, makes the same choice.
  - When the `at` given falls in the same second as a later `generated.at`, such as another tool's `…42.900Z`, it's written with that time's milliseconds, so a sign-off made now is always current.
    - A `generated.at` written past the millisecond, such as `…42.123456Z`, is taken up to the next millisecond, `…42.124Z`, so a reader that compares every digit, as Python's `datetime` does, still finds the sign-off at or after it.
    - **Rejected:** copying `generated.at`'s digits as written, which luxon can't convert to UTC past the millisecond.
  - `verifyRecord` refuses an `at` still before `generated.at`, as `invalidParams`, since that event would never be current; the CLI already refuses a record whose `generated.at` is ahead of the clock.
    - **Rejected:** renewing the signer's latest event in place for such an `at`, which drops a sign-off made before the change from the history.
  - An earlier event is never rewritten, and an old unquoted one stays unquoted, since §4 says a producer "SHOULD NOT re-serialize values that it did not change"; a renewed `at` is written quoted.
    - **Rejected:** re-quoting every event on the next sign-off, which would touch lines the sign-off didn't mean to change.
- **Each new event quoted, on one line or as a block mapping:** as of 2026-12-13, a new event's values are both double-quoted, whatever the record's other timestamps look like, following the owner's decision in issue [#386], or single-quoted for an actor holding a `"`, as Prettier leaves it, as of [#401]; the actor is written composed (NFC) (see [Which actors can sign a record](actor.md)).[^frontmatter-meaning]
  - As of 2026-12-18, the `style` setting in the okf config, `okf.config.json` or the `okf` key of `package.json`, which reaches `verifyRecord` as its `style` option, decides how a new event is laid out, as the owner settled in issue [#503]: on one line, `{ by: "…", at: "…" }`, or as a block mapping, `by:` and `at:` on lines of their own.[^event-layout]
    - `inline` always writes one line, however wide.
    - `block` always writes a block mapping.
    - `match`, the default, writes a block mapping when any existing event is one, or, with no event, when `generated` is; otherwise one line, unless that line would pass 80 columns, then a block mapping.
    - A first event goes bare, `verified: { … }`, when it's one line, and starts a `-` list when it's a block mapping, so a first event too wide for one line starts a list even when `generated` is one line; the meaning check takes the same choice.[^verified-append]
    - **Rejected:** every event on one line, in every style, as from [#386] until [#503]: Prettier wraps a line past 80 columns over several, which the edits then refused, so a signer with a long actor, such as one naming the person beside a username, could sign a record only once or twice.
    - **Rejected:** fixing only the refusal and keeping every event on one line, since Prettier still wraps a long one, and the frontmatter reformats on every sign-off.
    - **Rejected:** `block` as the default, which makes every short event three lines, in every repo, for a problem only long actors have.
    - **Rejected:** renaming the option, such as `okf.layout`, which costs a deprecation for no gain, since "block" and "flow" are YAML's own words.
    - **Rejected:** a house rule, with `--fix`, that rewrites every event into one layout, which rewrites events a sign-off didn't touch (§4).
    - **Rejected:** taking `block` out of `okf.style`, which would fail a config that names it.
  - The 80 columns are measured as Prettier 3.9.10 measures them, at the column the line starts at, against its default `printWidth`, so okf-tools writes one line exactly when Prettier keeps it; a test runs Prettier over actors in ASCII, East Asian scripts, emoji and combining marks to hold it there.[^event-layout]
    - okf-tools depends on the three packages Prettier bundles for it, at the versions it bundles: `get-east-asian-width`, `emoji-regex` and `narrow-emojis`. An emoji is two columns, or one when narrow; a wide or fullwidth East Asian character two; a control, combining mark or variation selector none; anything else one.
    - **Rejected:** code units, which count a wide character as one, so a name in a CJK script wraps again: 18 CJK characters are 66 code units, which Prettier wraps.
    - **Rejected:** `string-width` or `fast-string-width`, already in the lockfile through other packages, which disagree with Prettier's measure at thousands of code points, such as combining marks, Thai, Arabic and jamo, as of 2026-12-18, so the wrap returns for those scripts.
    - **Rejected:** counting every non-ASCII code point as two columns, which needs no dependency but writes a block mapping early for names Prettier keeps on one line.
    - A repo's own Prettier `printWidth`, `tabWidth` or `proseWrap: "always"` isn't read, so in such a repo a line may still wrap, or a long `by:` line fold, which the edits refuse.
  - An existing event keeps its layout, even one past 80 columns that a renewed `at` or a longer actor makes wrap: nothing rewrites a layout it didn't write.
  - A bare mapping becomes a `-` list when an event is added to it. A bare block mapping, `verified:` then its `by` and `at` on lines of their own, gains the list marker before its first key and two spaces before each later line, so no value is rewritten; it was refused before, which would have stopped a sign-off after a change.[^verified-append]
    - **Rejected:** rewriting it on one line, which re-serializes values the sign-off didn't change (§4).
  - A flow list gets the event after its last item, always on one line, since a flow list can't hold a block mapping; a block list gets it as a `-` item.
  - Any other `style` passed to `verifyRecord`, such as `null` from a caller without the types, is refused as `invalidParams`, as a bad `at` is.
  - Listing records (`findSignOffProblem`, or `findEditProblem` for `verifyRecord` alone) plans in the default style, since no refusal depends on the style.[^frontmatter-sign-off]
  - A sign-off left on disk is recognized by redoing it in every style, so one written before `okf.style` changed still counts as a sign-off on the re-run[^uncommitted-sign-offs]. One written unquoted by an earlier okf-tools doesn't, and is committed with a warning that it has other changes.
    - As of 2026-12-18, neither does a first event an earlier okf-tools wrote as a one-line `-` item, under `block`, or under `match` when `generated` was a block mapping, if still uncommitted when okf-tools is upgraded, since no style now writes a first event that way; a later event written on one line still counts, through `inline`. This was stated in [#503] rather than handled, since it needs an upgrade between a failed commit and its re-run.
  - The meaning check tells a null from an empty string, though the failsafe schema reads both as `""`.
  - A status other than `draft`, and other people's `at`, are never edited, so they may take any form.
  - The frontmatter is sliced out of the record by position, after any byte order mark, so no line ending outside an edit is rewritten, and a line an edit adds takes the line break of the line it follows.[^frontmatter-fence]
  - Only an unquoted `~`, `null`, `Null`, `NULL`, or empty value is null, for the reads and the edits alike; a quoted `"null"` is text.
    - As of 2026-12-13, an explicit tag decides too: `!!null ~` is null, while `!!str null` and `! null` are text, since YAML resolves only an untagged plain scalar, as the owner settled for [#375], for every field the reads judge.[^frontmatter-values]
    - The edits refuse a tagged null or empty value, such as `generated: !!null ~` or `!!str ""`, rather than replace it, since the tag would stay in front of the new value.
    - `!!null` with other text, such as `!!null foo`, isn't valid YAML, and is read as its text, as the parser reads it.
  - As of 2026-12-13, an empty `""` or `''` is replaced as a null is, since OKF reads an empty string as absent (§11.2) ([#379]): a `verified` holding one takes the new entry, and `okf touch` fills a `generated` holding one, both written over the empty quotes, keeping any comment after it.[^frontmatter-values][^frontmatter-layout]
    - An empty block scalar, `|` or `>`, is still refused, since it spans lines.
- **Strict UTF-8 reads:** as of 2026-11-25, a record is read as bytes and decoded only when it's valid UTF-8, keeping any byte order mark, so its text re-encodes to exactly the bytes on disk (issue [#27]).
  - A record that isn't valid UTF-8 can't be read: it's skipped in the checklist and fails a `--yes` run, with a line naming it.
  - The rollback writes back the text the record was read as, which is its original bytes.
  - The re-read before writing compares bytes, so a record saved since in another encoding counts as changed on disk, and nothing is written.
- **Never through a symlink:** as of 2026-11-25, a record is edited only at its own path: one whose real path differs, because it or a folder above it in the repo is a symlink, is refused with a reason naming where it leads (issue [#28]).
  - A linked record is skipped in the checklist and fails a `--yes` run, wherever the link leads, even to another record in the same bundle.
  - A bundle directory reached through a symlink fails the run before any record is read.
  - The re-read before writing counts a record replaced by a symlink since it was listed as changed on disk, so nothing is written through it.
  - Each write opens the record with `O_NOFOLLOW`, so a symlink swapped in at the record's own name after that re-read fails the write, and the others roll back, rather than edit the file it points to. A folder above it swapped for a symlink in that window isn't caught.
- **All or nothing before writing:** if any chosen record refuses the edit, nothing is written.
  - As of 2026-11-12, a record the edits would refuse is reported when the records are listed and left out of the selection, so it can't hold the others back; the write-time refusal still guards a record changed on disk since.
- **Re-read before writing:** each record is read again just before the write; if one changed on disk since it was listed, such as an edit saved while the prompt was open, nothing is written.
  - As of 2026-11-25, a record that can't be read any more, such as one deleted while the prompt was open, also writes nothing, with a message naming it (issue [#34]).
- **Re-stamped at confirmation:** the edits are rebuilt with the current UTC time at write time, so `verified.at` is when the person confirmed, not when the checklist opened.
- **Checked with git before writing:** as of 2026-11-25, a committing run asks git first whether it would commit just these files, and writes nothing, naming why, when it wouldn't (issue [#29]):
  - a merge or cherry-pick in progress, since git refuses a commit of only some files during one;
  - a path `git add --dry-run` refuses, such as an ignored file or one beyond a symlinked folder.
- **A failed write rolls back:** if a write fails partway, the records already written get their original text back.
  - As of 2026-11-25, the rollback is best effort: it tries every record written so far and the one whose write failed, which may be left truncated, and the message names each one it couldn't restore, in place of "No files changed." (issue [#34]).
- **Failures are outcomes, not exceptions:** as of 2026-11-25, a file or git call that fails on the way (re-reading a record, listing a bundle, `git status`) ends the run with exit `1` and a message naming the path, and closes the interactive prompts cleanly (issue [#34]).
  - A commit whose hash can't be read back still counts as committed, reported as `(hash unknown)`, since git made it.
- **The commit names only the verified files:** `git add -- <files>`, then `git commit -m <message> -- <files>`, so anything else staged stays out of it.
  - As of 2026-12-18, an interactive sign-off that asked for the signer's display name names the config file too, `okf.config.json` or `package.json`, with the answer saved to `okf.displayNames`, as the owner settled in issue [#507] (see [How okf verify asks for a missing display name](display-name-question.md)).[^apply]
    - The config's edit is one more file in the same all-or-nothing write: it's re-read before writing, checked with git, and rolled back with the records.
    - A config with other uncommitted changes is never committed: the name signs the records, and the config is left as it was.
    - When a hook rejects the commit, the config's edit stays on disk with the records, and the message says to commit it with them, since a re-run doesn't ask again and so names only the records.
  - A chosen record with other uncommitted changes is committed whole, with a warning listing it first.
    - As of 2026-11-25, a record new to the repo (untracked, or added to the index) isn't listed, since every line of it is new (issue [#35]).
- **A rejected commit is unstaged:** if a hook rejects it, the files are unstaged again so the next unrelated commit doesn't pick them up; the edits stay on disk, and the hook's output is printed.
  - As of 2026-11-25, a `--yes` run's message says to run the same command again once the commit can go through, and that re-run commits the sign-off left on disk as it is (see [What `--yes` verifies](yes-selection.md); issue [#29]).
  - Staging done before the run for those same files is lost; their content isn't.
- **It never pushes and never passes `--no-verify`.** `--no-commit` stops after the write.

## Why

- A record that's half-verified, or verified with text the person never saw, is worse than one left as a draft; each guard keeps the result to "all verified as reviewed" or "nothing changed".
- A lossy decode turned each byte it couldn't read into U+FFFD, so verifying a Latin-1 record rewrote bytes in its body, and a rollback wrote that damage back while saying no files changed. The OKF spec requires UTF-8, so refusing such a record costs nothing a valid one needs (issue [#27]).
- Writing through a symlink rewrote whatever it pointed at, a file outside the repo included, while git committed the link itself, so the sign-off was left uncommitted or the commit failed (issue [#28]). A repo that links records on purpose is refused with the reason, since no write through the link can be committed at the record's path.
- Hooks are the repo's own checks, so a sign-off goes through them like any other commit; pushing stays the person's step.
- These guards came from two `/code-review` passes and PR review on PR [#2].
- A sign-off left on disk after a failed commit used to be stranded: a re-run skipped the record as already verified and exited `2` (issue [#29]). Git's known refusals are now caught before anything is written, and the re-run finishes the rest.
  - Restoring the files when the commit fails was considered and not adopted on 2026-11-25: it would undo a hook that reformats the record, and reverse "the edits stay on disk" above.
- A raw `ENOENT` from a deleted record, or a prompt frame left open, tells the person nothing about which record or what state the files are in; the code audit (issue [#25]) found the unguarded calls, and issue [#34] made each return a reason that the run mode prints.
- OKF v0.3 lets a record's frontmatter use any layout of a YAML 1.2 mapping under the core schema, with no key given twice and, as it advises, no custom tags (§4), so reading must accept every such layout, but a writer may refuse one. Each layout the edits accepted beyond the common ones (anchors, aliases, multi-line flow collections, `?` keys) needed its own code path and drew its own review findings; an allowlist turns the unknown layouts into refusals instead of bugs, and every `verified` field in the owner's bundles as of 2026-11-12 was already a one-line `{ by, at }`.
- The `yaml` package's CST layer (`CST.setScalarValue`) was tried for the value overwrites on 2026-11-12 and not adopted: an empty value (`at:`) has no CST token, so the range-based edit was needed anyway, and the values written (`stable`, an ISO timestamp) never need the escaping it adds. A full round-trip with `doc.toString()` was also rejected: it changed 13 of the owner's records, such as `[a, b]` to `[ a, b ]`.
- A new entry was always written inline and unquoted, so a record that writes `generated` as a block, or quotes its timestamps, got a sign-off that didn't match the rest of it (issue [#48]). Matching the record avoided choosing a timestamp style for the owner, since some YAML parsers coerce an unquoted timestamp into a date (upstream issue 56); as of 2026-12-13 both values of a new event are double-quoted on one line instead, so every reader reads the timestamp as text, and an actor in any script back as written: unquoted, `by: human:Smith, Jr.` in a flow mapping reads as `human:Smith` and a key `Jr.` (issue [#386]).
- A long actor made the one-line rule fail: `human:TrazomGnagflow1756 (Wolfgang Amadeus Mozart)`, 50 characters, makes a one-line list event 92 columns wide, which Prettier wraps over several lines, and the edits then refused the record, so the next sign-off, `--revoke`, or another signer's sign-off failed (issue [#503]). Its block mapping is 60 columns wide, which Prettier keeps, so a long event written that way stays put.
- Renewing the signer's one event in place lost each earlier sign-off, and revoking took out every one, though §5.3 keeps them as history; the [#367] audit found it, and the owner chose on 2026-12-13 to append and keep them (issue [#386]).
- Property tests with `fast-check` generate the allowed layouts and check the edits' meaning and untouched lines on each; they found the insert point after a block whose last value is empty, and, with a wider generator, after a `? generated` key with no value.
- Reading with hand-written patterns mis-read valid YAML: reordered keys, escaped quotes, `at:` inside other values, nested lists, comments (issue [#8]). A parser reads every form YAML allows; it's used to find positions, not to re-serialize, so the no-reformatting rule holds.

## Consequences

- Running `okf-verify` with unrelated work staged is safe; that work stays staged and uncommitted.
- Changing the write path means keeping each guard above, or updating this record in the same PR.
- `okf check --fix` writes records under the same guards, but never changes what `generated` or `verified` say, only how their `by` and `at` are quoted, as of [#401], and commits nothing (see [What okf check --fix fixes, and how it writes](fixes.md)).

## Links

- [#2] — extracting `okf-verify` into this package, whose reviews brought the guards.
- [#8] — reading frontmatter with a parser instead of patterns.
- [#25] — the audit that found the unguarded calls.
- [#27] — refusing a record that isn't valid UTF-8.
- [#28] — refusing a record reached through a symlink.
- [#29] — asking git before writing.
- [#32] — renewing the signer's latest entry.
- [#34] — outcomes instead of exceptions, and the rollback.
- [#35] — leaving a record new to the repo out of the diff.
- [#48] — a new entry in the record's own style.
- [#161] — taking out a re-stamp's reason on sign-off.
- [#169] — `okf check` reporting an anchor set twice as `E002`.
- [#177] — refusing an anchor set twice before an edit.
- [#367] — the audit against OKF v0.3 that found the lost history.
- [#375] — an explicit `!!str null` read as text, and a null `description` and `type` as none.
- [#379] — null, empty and single-item values read as OKF v0.3 §11.2 says, an empty `generated` and `verified` edited as a null one.
- [#382] — keys compared by YAML 1.2's core schema, tags outside it left as text for the reads and refused by the edits.
- [#386] — where the owner chose to keep every sign-off as history, and write each new event on one line, both values double-quoted.
- [#401] — single quotes for an actor holding a `"`, and `okf check --fix` quoting `by` and `at`.
- [#503] — where the owner chose to accept events Prettier wrapped, write block mappings under `block`, and have `match` switch to one past 80 columns.
- [#507] — where the owner chose to commit the display name an interactive sign-off asks for with the records it signs.

[^apply]: `src/apply.ts`, which writes and commits sign-offs.

[^frontmatter-edit]: `src/frontmatter/edit.ts`, `verifyRecord`'s position-based edits.

[^event-layout]: `src/frontmatter/event-layout.ts`, how a new event is laid out from `okf.style`, and a line measured as Prettier measures it.

[^frontmatter-meaning]: `src/frontmatter/meaning.ts`, the checks that an edit keeps its meaning.

[^frontmatter-layout]: `src/frontmatter/layout.ts`, the allowlist of editable layouts.

[^frontmatter-read]: `src/frontmatter/read.ts`, the field reads.

[^verified-append]: `src/frontmatter/verified-append.ts`, the edits that append an event in any layout of `verified`.

[^verified-edit]: `src/frontmatter/verified-edit.ts`, the edits that append or renew the signer's `verified` event.

[^frontmatter-shared]: `src/frontmatter/shared.ts`, the failsafe-schema parse and the anchor finder.

[^frontmatter-values]: `src/frontmatter/values.ts`, the null and absent-value reads.

[^frontmatter-position]: `src/frontmatter/position.ts`, the positions the edits share.

[^frontmatter-fence]: `src/frontmatter/fence.ts`, the frontmatter sliced out between its fences by position.

[^git]: `src/git.ts`, running git, its config and base ref, and commits.

[^git-blobs]: `src/git-blobs.ts`, a file's text at a commit, and its diff since.

[^git-paths]: `src/git-paths.ts`, the working tree and index reads.

[^repo]: `src/repo.ts`, loading records.

[^repo-paths]: `src/repo-paths.ts`, resolving bundles and record paths.

[^repo-write]: `src/repo-write.ts`, writing records.

[^records]: `src/records.ts`, the sign-off edits.

[^frontmatter-fields]: `src/frontmatter/fields.ts`, which takes out a re-stamp's reason.

[^frontmatter-sign-off]: `src/frontmatter/sign-off.ts`, the sign-off and its listing check.

[^uncommitted-sign-offs]: `src/uncommitted-sign-offs.ts`, the sign-offs on disk that `HEAD` doesn't hold, recognized by redoing them in every style.

[#2]: https://github.com/jjloneman/okf-tools/pull/2
[#8]: https://github.com/jjloneman/okf-tools/issues/8
[#25]: https://github.com/jjloneman/okf-tools/issues/25
[#27]: https://github.com/jjloneman/okf-tools/issues/27
[#28]: https://github.com/jjloneman/okf-tools/issues/28
[#29]: https://github.com/jjloneman/okf-tools/issues/29
[#32]: https://github.com/jjloneman/okf-tools/issues/32
[#34]: https://github.com/jjloneman/okf-tools/issues/34
[#35]: https://github.com/jjloneman/okf-tools/issues/35
[#48]: https://github.com/jjloneman/okf-tools/issues/48
[#161]: https://github.com/jjloneman/okf-tools/issues/161
[#169]: https://github.com/jjloneman/okf-tools/issues/169
[#177]: https://github.com/jjloneman/okf-tools/issues/177
[#367]: https://github.com/jjloneman/okf-tools/issues/367
[#375]: https://github.com/jjloneman/okf-tools/issues/375
[#379]: https://github.com/jjloneman/okf-tools/issues/379
[#382]: https://github.com/jjloneman/okf-tools/issues/382
[#386]: https://github.com/jjloneman/okf-tools/issues/386
[#401]: https://github.com/jjloneman/okf-tools/issues/401
[#503]: https://github.com/jjloneman/okf-tools/issues/503
[#507]: https://github.com/jjloneman/okf-tools/issues/507
