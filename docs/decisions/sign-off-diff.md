---
type: Decision
title: What a re-verification shows as changed
description: The diff from the newest commit that set the signer's current `verified.at` in a record not generated again after it, followed back across the record's renames with no change, to the record on disk; with no such commit, no sign-off, or a move git can't pair, the whole record; shown before the interactive confirm and by `okf diff`.
tags:
  - change-detection
  - git
  - history
  - interactive
  - okf-diff
  - okf-verify
  - timestamps
  - verification
sources:
  - id: diff
    resource: ../../src/diff.ts
    title: src/diff.ts, the okf diff command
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
    title: src/git-renames.ts, the files renamed with no change
  - id: interactive
    resource: ../../src/interactive.ts
    title: src/interactive.ts, the interactive verify mode
  - id: record-lineage
    resource: ../../src/record-lineage.ts
    title: src/record-lineage.ts, a record's commits followed back across its renames with no change
  - id: sign-off-diff
    resource: ../../src/sign-off-diff.ts
    title: src/sign-off-diff.ts, what changed since a sign-off
status: draft
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-09T05:40:21Z }
verified: { by: human:jjloneman, at: 2026-12-07T17:31:49Z }
x-okf-restamp-reason: "a cited file changed for #263 to follow a module moved with only its imports changed, in nothing this record describes"
---

# What a re-verification shows as changed

A record that was signed off and then regenerated needs a fresh sign-off, but the checklist only said it had changed, so the signer had to find what changed by hand before confirming.

## Decision

As of 2026-12-09, from `readSignOffDiff` in `src/sign-off-diff.ts`[^sign-off-diff], `readRecordLineages` in `src/record-lineage.ts`[^record-lineage], `listPathChanges` in `src/git-history.ts`[^git-history], `readWorkingTree` in `src/git-renames.ts`[^git-renames], `readTextAt` and `diffSince` in `src/git-blobs.ts`[^git-blobs], `isShallowRepo` in `src/git.ts`[^git], `src/interactive.ts`[^interactive], and `src/diff.ts`[^diff]:

- **The diff starts at the commit that set the signer's current sign-off.** Of the record's commits, followed back across each rename git made of it with no change, as `okf check` follows them (see [How okf check judges whether a sign-off still holds](trust-rules.md)), it is the newest that:
  - holds the same `verified.at` for the signer as the disk, compared to the second;
  - has no parent that holds it, so the commit set it rather than inherited it; a commit that adds the record counts, as `okf verify` on a new record or a squash merge does;
  - holds the record verified, not generated again after the sign-off, so what it holds is what was signed.
  - The parents are read as committed, so a merge, or a branch whose commits interleave with it by date, never hides it; `--no-follow` and `--no-show-signature` keep `log.follow` and `log.showSignature` from changing what git lists.
  - Each commit is read at the path the record had there, and its parents at the path it had in them, so a move with `git mv`, committed or held in git's index, is never taken for the sign-off, and an edit made before the move still shows, as [#283] asked.[^record-lineage]
  - A rename with a change, or one in a merge, isn't followed, so the commit that made it adds the record and counts as now; so does an edit on top of an uncommitted `git mv`, which leaves no commit at the new path, so the whole record is shown.
  - The diff runs from that commit to the file on disk, so committed and uncommitted changes since both show.
  - **From a path the record had before a move,** git diffs both paths at once with `--find-renames=1%`, so it pairs them as one rename whenever they share anything, under its `rename from` and `rename to` lines.[^git-blobs] A diff with no hunk is empty, so the rename lines alone never read as a change, even when the disk's bytes differ from the commit's only by git's line-ending conversion. When git prints no line that starts `rename from`, splitting at line feeds alone so a carriage return in the record never starts one, as when it tracks another file at the old path or the new path isn't in its index, the whole record is shown under a heading that names the commit and the old path, since that diff would show another file's changes, or no current text.[^sign-off-diff]
    - **Rejected:** `formatDiff` from `src/text-diff.ts` on the two texts, whose diff has no context lines and isn't minimal, unlike every other diff shown here.
    - **Rejected:** `git diff --no-index` with the old text on stdin, which names the old side `-`, so its headers would be rewritten by hand.
  - **Rejected:** the oldest of the newest commits holding the sign-off in a row, which a merged branch's later commit cuts short.
  - **Rejected:** the last commit made by okf-tools' own commit message, which misses a sign-off made by hand and committed, and one squashed into another commit.
  - **Rejected:** the diff against the base branch, which shows the branch's changes, not the ones since the signer last read the record.
- **With no such commit, the whole record is shown, and the heading says why.** That covers a sign-off on disk that no commit holds, as one made by hand and not committed, and one committed only in a record generated again after it, as a sign-off restored by hand after a regeneration, and a shallow clone whose oldest commit holds it, since no commit there shows what the signer read.
  - **Rejected:** following renames with `git log --follow`, which guesses at renames; the history follows only the renames git made with no change.
- **A record the signer never signed off is shown whole**, under a heading that says so.
- **What is shown is plain text:** the diff ignores color, external drivers, text conversion and `-diff` attributes, and control characters print as `\x..` escapes, so a record can't redraw the lines under review.
- **The interactive mode shows it for each chosen record**, after the checklist and before the files and the confirm, colored by line in a terminal; a diff git can't produce is a warning, and the confirm is still asked.
- **`okf diff <record>...` prints the same,** for records named as `okf verify --yes` names them, with `--bundle` and `--by`, and changes nothing. Every line carries the `[okf]` prefix, as all its output does, and it exits `0` worked, `1` failed.
  - The non-interactive verify shows no diff.

## Why

- The commit that set the sign-off is the last state the signer read, so a diff from it is exactly what a re-verification needs to review.
- Walking the history by the value of `verified.at`, not by commit message, finds a sign-off however it was made and committed.
- Following the record across the moves git made with no change keeps the diff starting where the signer last read it, wherever the record sits now, as `okf check` already judges it.
- Showing the whole record when history can't say what was signed keeps the review complete rather than silently short.

## Links

- [#56] — showing what changed since the signer's last sign-off.
- [#274] — following a record's own renames with no change for `okf check`'s `T007`.
- [#283] — following them here too, so a move isn't taken for the sign-off.
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [How okf-tools lays out its commands](command-layout.md)
- [What a record counts as changed against](base-ref.md)

[^sign-off-diff]: `src/sign-off-diff.ts`, what changed since a sign-off.

[^git]: `src/git.ts`, running git, its config and base ref, and commits.

[^git-blobs]: `src/git-blobs.ts`, a file's text at a commit, and its diff since.

[^git-history]: `src/git-history.ts`, the commits that changed a path.

[^git-renames]: `src/git-renames.ts`, the files renamed with no change.

[^record-lineage]: `src/record-lineage.ts`, a record's commits followed back across its renames with no change.

[^interactive]: `src/interactive.ts`, the interactive verify mode.

[^diff]: `src/diff.ts`, the `okf diff` command.

[#56]: https://github.com/jjloneman/okf-tools/issues/56
[#274]: https://github.com/jjloneman/okf-tools/issues/274
[#283]: https://github.com/jjloneman/okf-tools/issues/283
