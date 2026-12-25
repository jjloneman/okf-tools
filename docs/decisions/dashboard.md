---
type: Decision
title: "How okf dashboard lists the records to verify"
description: "`okf dashboard`, run by the reusable `okf-dashboard.yml` on a push to the default branch, keeps one GitHub issue listing every record there that no signer's sign-off covers, with why and what changed; the issue closes when the list empties and the same one reopens, an edit by anyone but the bot replaces it, and `okf init --dashboard` writes its caller."
tags:
  - github-actions
  - issues
  - okf-dashboard
  - okf-init
  - okf-status
  - permissions
  - safety
  - verification
sources:
  - id: dashboard
    resource: ../../src/dashboard.ts
    title: src/dashboard.ts, the okf dashboard run
  - id: dashboard-caller
    resource: ../../src/dashboard-caller.ts
    title: src/dashboard-caller.ts, the dashboard caller's triggers
  - id: dashboard-commits
    resource: ../../src/dashboard-commits.ts
    title: src/dashboard-commits.ts, the commit each hidden line keeps
  - id: dashboard-issue
    resource: ../../src/dashboard-issue.ts
    title: src/dashboard-issue.ts, what a run does with the issue
  - id: dashboard-records
    resource: ../../src/dashboard-records.ts
    title: src/dashboard-records.ts, which records wait
  - id: dashboard-text
    resource: ../../src/dashboard-text.ts
    title: src/dashboard-text.ts, the issue's text
  - id: file-commits
    resource: ../../src/file-commits.ts
    title: src/file-commits.ts, the commits that changed several files
  - id: files-diff
    resource: ../../src/files-diff.ts
    title: src/files-diff.ts, several files' diffs in one git call
  - id: github-issues
    resource: ../../src/github-issues.ts
    title: src/github-issues.ts, the calls to GitHub's issues API
  - id: okf-dashboard-workflow
    resource: ../../.github/workflows/okf-dashboard.yml
    title: .github/workflows/okf-dashboard.yml, the reusable workflow
  - id: sign-off-diffs
    resource: ../../src/sign-off-diffs.ts
    title: src/sign-off-diffs.ts, what changed in each record since its sign-off
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-25T13:06:17Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-16T01:00:11Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:21:49Z" }
  - { by: "human:jjloneman", at: "2026-12-25T13:20:46Z" }
---

# How okf dashboard lists the records to verify

A pull request's sign-off comment lists its own drafts, but once one merged with a draft, or a later merge changed a file a signed-off record cites, only `okf status` in a terminal said so. [#208] asked for a running list on GitHub, as Renovate's dependency dashboard is, with a box to sign each record off. It was split on 2026-12-14: [#437] made `okf status` list a record whose cited file changed, [#208] keeps the list, and [#438] adds the boxes (see [How a record is signed off from the dashboard](dashboard-sign-off.md)).

## Decision

As of 2026-12-15, from `src/dashboard.ts`[^dashboard], `src/dashboard-records.ts`[^dashboard-records], `src/dashboard-text.ts`[^dashboard-text], `src/dashboard-issue.ts`[^dashboard-issue], `src/dashboard-commits.ts`[^dashboard-commits], `src/dashboard-caller.ts`[^dashboard-caller], `src/github-issues.ts`[^github-issues] and `okf-dashboard.yml`[^okf-dashboard-workflow]:

- **The list is one issue**, titled "📝 OKF records to verify", which `okf dashboard` writes as `github-actions[bot]` from a checkout of the default branch.
  - **Rejected:** a comment on a pinned issue, which the sign-off code already read, since an issue's description keeps the same edit history (probed on [#433], 2026-12-14) and is where a reader looks first.
  - **Rejected:** listing every open pull request's drafts too, since each one's sign-off comment lists its own.
- **A record is listed when no signer's sign-off holds:** no signer verified it, it changed since one did, or a file it cites changed since it was verified.
  - A sign-off dated ahead of the clock doesn't hold, as everywhere in okf-tools, and its row says that, rather than that the record changed.
  - A signer is `okf.verifiedBy` or any actor in `okf.signers`, and one current sign-off by any of them settles a record. With neither set, the run fails, naming both.
  - It's read with `okf status`'s own loader and its check of cited files, not from `okf status --format json`, which judges by one signer: with two, a record only the second signed reads as never verified (probed on 2026-12-15).
  - **Rejected:** adding every signer's state to that report, which bumps its `schemaVersion` and breaks its readers.
  - A record a sign-off would refuse as it stands is listed with the reason, and one that can't be read is named apart from the rows; while any is unread, the issue stays open.
  - A bundle with uncommitted changes, or a shallow clone, fails the run, since a row names a blob and a commit, and the cited files need the history.
- **What changed in the listed records is read for all of them at once**, as of 2026-12-25 ([#563]): their histories in one `git log`, the versions their commits hold in one `git diff-tree` and one `git cat-file --batch`, and their diffs in one `git diff`.[^sign-off-diffs] With 100 records edited since their sign-offs, a run starts 20 git processes where it started 1,110.
  - Each record's diff, or why it has none, is the one `okf diff` gives (see [What a re-verification shows as changed](sign-off-diff.md)). A record these calls can't answer for, such as one whose moved path git may quote, or every one when git's config changes a diff's prefixes, is read alone, as before.
  - The one `git diff` starts from a scratch index in the system's temporary folder, which holds each record as its own sign-off left it, since `git diff` compares every file with one commit. It touches neither the repo's index nor its files, and turns off the `post-index-change` hook, which git would run for an index that isn't the repo's.[^files-diff]
    - A git that runs hooks set in its config but has no `hook.<event>.enabled`, such as Apple's 2.54.0, still runs one set there (probed on 2026-12-25).
  - A moved record's diff then names its new path on both sides, so the old one is written into its two header lines, for paths of plain ASCII only.
  - **In a history with a merge, each listed record still adds one `git log`,** and one for each move it made, where it added about eleven git processes before. Git simplifies history at a merge by every pathspec at once, so one `git log` for all could list other commits than each record's own (see [How okf check judges whether a sign-off still holds](trust-rules.md)).[^file-commits]
    - **Rejected:** `git log --full-history` for them all, with git's simplification redone here, since a slip there would move where a diff starts, unseen.
  - **Rejected:** `formatDiff` from `src/text-diff.ts` on the texts already read, whose diff isn't the one `okf diff` shows.
  - **Rejected:** one `git diff` for each commit that signed records off, which still grows with the sign-offs.
- **Rows have a box only with `--checkbox`**, as of 2026-12-16 ([#438]), which the workflow passes for its `checkbox` input, off by default. A run keeps a box checked while a person's check of it stands and its row's hidden line is the same.
  - Records verified from their boxes are listed apart, as waiting to merge, with their own hidden lines.
- **When the list empties, the issue closes, and the same one reopens next time**, the owner's pick on [#208]; its text and its state change in one call.
  - **Rejected:** a new issue each time, which leaves stale links and a pile of closed issues.
  - **Rejected:** an open issue saying nothing waits, since the issues list then can't show whether anything does.
  - An issue someone closes while records wait stays closed until the list changes.
- **Each row has a hidden line, the sign-off comment's own**, with the record's path, its blob and a commit, so a sign-off reads them with the code that reads the comment's.
  - The commit is the one the record was first listed at, for as long as the record and every file it cites are the same, decided by `compareCitedObjects`, the check a sign-off makes.
  - A record a sign-off would refuse gets an `okf-listed` line instead, which no sign-off reads.
- **A record's text can't pass for the issue's own.** Titles, paths, reasons and errors are escaped onto one line, and a diff is fenced with more backticks than it holds and indented under its row.
- **An issue anyone but the bot ever edited is never edited again**, but for an edit that only checks or unchecks boxes, by the sign-off comment's trust rule: the next run opens a new one, then closes the old and takes its marker off.
  - So does one with 100 revisions, since every run reads the whole history and a repo's dashboard never ends.
  - An edit can move or delete the marker a run finds the issue by, so an open issue the bot opened with the dashboard's title counts too. One someone both renamed and left without its marker isn't found, and stays open until someone closes it.
  - **Rejected:** taking the marker anywhere in the text, which misses a deleted one.
  - **Rejected:** reading the edit history of every open issue the bot opened, which costs a call for each on every push.
  - The new issue is opened first, so a run that fails between leaves two, and the next run closes the older.
  - **The trust has a limit:** anyone with write access can push a workflow that writes an issue as `github-actions[bot]`, so the list is as trustworthy as write access, as the sign-off comment is (see [How a record is signed off from GitHub](sign-off-from-github.md)).
- **A run that changes no row writes nothing**, comparing the text without the line that names the commit it was read at.
- **The text stops at 60,000 characters.** Diffs, each at most 80 lines, are left out first, then rows with their hidden lines, with a count of the rest and `okf status` to list them.
- **The workflow is its own, `okf-dashboard.yml`**, whose job `refresh` asks for `contents: read` and `issues: write`. As of 2026-12-16, a second job, `sign-off`, runs before it when the boxes are on, and asks for no more.
  - **Rejected:** an input on `okf-check.yml` or `okf-sign-off.yml`, since a called job that asks for more than its caller grants fails the run before it starts, with the input off too.
  - **Rejected:** writing it as the sign-off app, which would need a new Issues permission, and whose edits start workflows, so each refresh would start the sign-off job.
  - It checks out the default branch by name with its whole history, keeps no git credentials, runs no install scripts, and gives the token to the `okf dashboard` step alone.
  - Its concurrency group is on the job and never cancels a running refresh, so two runs never both open an issue.
- **`okf init --dashboard` writes its caller, `.github/workflows/okf-dashboard-caller.yml`**, the owner's pick on [#208], which every later `okf init` refreshes and `--check` checks, as it does the other callers (see [How okf init writes the workflow callers](workflow-callers.md)).
  - **Rejected:** writing it under `--workflows`, which would give every repo that refreshes its callers a workflow that can write issues, unasked.
  - **Rejected:** leaving it to be copied by hand.
  - It runs on a push to the branch `origin/HEAD` names when it's first written, and from the Actions tab. The branch is then kept as the file has it, since a checkout in CI has no `origin/HEAD`, so `--check` there would take any other default branch for a mistake.

## Why

- The records that need the owner are the ones a merge leaves behind, and nothing on GitHub named them.
- One issue that opens and closes shows in the issues list, and on a phone, whether anything needs verifying.
- Sharing the sign-off comment's hidden lines, trust rule and escaping means one set of rules decides what may be signed, wherever it's listed.

## Links

- [Issue #208][#208], which asked for the dashboard, with the owner's picks on boxes, on closing the issue and on `okf init`
- [Issue #433][#433], the throwaway issue the edit history was probed on
- [Issue #437][#437], which made `okf status` list a record whose cited file changed
- [Issue #438][#438], which signs a record off from a box on its row
- [Issue #563][#563], which asked for the listed records' changes in a few git calls
- [What a re-verification shows as changed](sign-off-diff.md)
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [How a record is signed off from the dashboard](dashboard-sign-off.md)
- [How okf status reports a bundle's trust state](status-report.md)
- [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)
- [How a record is signed off from GitHub](sign-off-from-github.md)
- [How okf init writes the workflow callers](workflow-callers.md)

[^dashboard]: `src/dashboard.ts`, which reads the records, plans and writes the issue, and retires the one it replaces.

[^dashboard-records]: `src/dashboard-records.ts`, which judges each record by every signer.

[^dashboard-text]: `src/dashboard-text.ts`, the issue's rows, diffs, hidden lines and length cap.

[^dashboard-issue]: `src/dashboard-issue.ts`, which finds the issue and decides whether to open, edit, close or replace it.

[^dashboard-commits]: `src/dashboard-commits.ts`, which keeps the commit a record was first listed at.

[^dashboard-caller]: `src/dashboard-caller.ts`, which writes the caller's triggers, from its own branches on a refresh.

[^github-issues]: `src/github-issues.ts`, which lists, opens and edits the issues.

[^okf-dashboard-workflow]: `.github/workflows/okf-dashboard.yml`, the job, its permissions and its inputs.

[^sign-off-diffs]: `src/sign-off-diffs.ts`, which reads the records' histories, versions and diffs together.

[^file-commits]: `src/file-commits.ts`, one `git log` for several files, or one each with a merge.

[^files-diff]: `src/files-diff.ts`, the scratch index and the one diff from it.

[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#433]: https://github.com/jjloneman/okf-tools/issues/433
[#437]: https://github.com/jjloneman/okf-tools/issues/437
[#438]: https://github.com/jjloneman/okf-tools/issues/438
[#563]: https://github.com/jjloneman/okf-tools/issues/563
