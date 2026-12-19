---
type: Decision
title: "How a record is signed off from the dashboard"
description: "With `checkbox: true` on `okf-dashboard.yml`, off by default, a signer verifies a record by checking its box on the dashboard issue, and `okf sign-off --dashboard` puts every such sign-off on one pull request from `okf-sign-off/dashboard`, rebuilt as one commit on the default branch; every run judges each one again from that person's own edit in the issue's history, and takes off any whose record or cited files changed."
tags:
  - branches
  - github-actions
  - issues
  - okf-dashboard
  - okf-sign-off
  - permissions
  - pull-requests
  - safety
  - verification
sources:
  - id: dashboard-box
    resource: ../../src/dashboard-box.ts
    title: src/dashboard-box.ts, a row's box and the edit that only toggles one
  - id: dashboard-judge
    resource: ../../src/dashboard-judge.ts
    title: src/dashboard-judge.ts, the checks on each sign-off
  - id: dashboard-sign-off
    resource: ../../src/dashboard-sign-off.ts
    title: src/dashboard-sign-off.ts, the okf sign-off --dashboard run
  - id: dashboard-ticks
    resource: ../../src/dashboard-ticks.ts
    title: src/dashboard-ticks.ts, who checked which box
  - id: github-standing
    resource: ../../src/github-standing.ts
    title: src/github-standing.ts, the calls on the branch and its pull request
  - id: okf-dashboard-workflow
    resource: ../../.github/workflows/okf-dashboard.yml
    title: .github/workflows/okf-dashboard.yml, the reusable workflow
  - id: sign-off-branch
    resource: ../../src/sign-off-branch.ts
    title: src/sign-off-branch.ts, the branch and its pull request
  - id: standing-lines
    resource: ../../src/standing-lines.ts
    title: src/standing-lines.ts, the hidden lines for what waits
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T04:41:08Z" }
verified: { by: "human:jjloneman", at: "2026-12-19T01:10:52Z" }
---

# How a record is signed off from the dashboard

The dashboard issue lists every record on the default branch that needs verifying (see [How okf dashboard lists the records to verify](dashboard.md)), and [#438] lets a signer verify one there by checking its box. A pull request's sign-off commits to a branch someone already opened; here there's none, so the job keeps one of its own.

## Decision

As of 2026-12-16, from `src/dashboard-sign-off.ts`[^dashboard-sign-off], `src/dashboard-judge.ts`[^dashboard-judge], `src/dashboard-ticks.ts`[^dashboard-ticks], `src/dashboard-box.ts`[^dashboard-box], `src/standing-lines.ts`[^standing-lines], `src/sign-off-branch.ts`[^sign-off-branch], `src/github-standing.ts`[^github-standing] and `okf-dashboard.yml`[^okf-dashboard-workflow]:

- **Each row a sign-off would take has a box, with `checkbox: true`, off by default**, so a repo without the GitHub App keeps the plain list. A row a sign-off would refuse has none.
  - **Rejected:** a "verify all" box, the owner's pick at the plan review on 2026-12-14. A dashboard gathers records from many merged pull requests, so one box over all of them signs what no one opened.
- **Sign-offs wait on one pull request, from `okf-sign-off/dashboard`**, opened by the app, which the owner merges; the owner's pick, too.
  - **Rejected:** a pull request for each check, each with its own CI run to wait for and merge.
  - **Rejected:** a commit straight to the default branch, which a ruleset such as this repo's refuses.
- **The job runs on each check or uncheck, each push to the default branch and each manual run, and rebuilds the branch each time what waits changes**: one commit on the default branch's latest, holding only sign-offs that still pass every check, moved there with a forced update. The owner picked this on 2026-12-15, over the issue's plan.
  - The plan merged the default branch in only when a record checked now had changed there. A record already waiting, or a file it cites, could then change on the default branch and still merge as verified: reproduced in a scratch repo on 2026-12-15, where the squash-merge was clean and `okf status` listed both records as settled.
  - **Rejected:** keeping to the plan, with that gap between checks.
  - **Rejected:** rebuilding on a check only, with a warning on the dashboard after a push, since a warning doesn't stop a merge.
  - **The cost:** the app's key is used on every push to the default branch, and the app force-updates a branch, though only this one, which no one else is meant to push to. It needs no permission the app didn't have.
  - Nothing is written while the sign-offs are the same and the branch changes exactly their files, so most pushes start no checks on the pull request.
  - A merge in the moments between a push and the end of its run can still bring in a sign-off of the older text.
- **Who signed what is read only from the issue's edit history, again on every run**: the person's own edit, in which that box went from unchecked to checked.
  - Only an edit GitHub attributes to a `User` counts. GraphQL gives an app's login without `[bot]`, so a login alone can't tell an app from a person.
  - The issue's hidden lines for what waits, and the branch, are never proof. Anyone with write access can push a workflow that edits the issue as `github-actions[bot]`, or push to the branch, so a line or a commit saying "a signer verified this" could be forged. The lines only say which edit to look at.
  - Anything pushed to the branch is gone at the next run. Until then it's on the pull request, so read its diff before merging, as for any other.
  - **Rejected:** trusting the hidden lines, as the sign-off comment's are for which text was shown, since here they'd stand for a person's word.
- **A check is spent once its record was listed with a box again** after its sign-off waited, on that issue or on a later one the run reads: the pull request was closed or merged, or the record changed. So a forged hidden line can't bring back a sign-off someone declined; the person checks the box again.
  - A text someone deleted from the history counts as listing it, since it can't show that it didn't.
  - The run reads the current issue and each one a waiting sign-off names. A dashboard in between, that neither names, isn't read, so a decline shown only there can be missed. The text is still the one that person checked, and the pull request still needs merging.
- **A row counts only when its link and path show the record its hidden comment names**, since a workflow could otherwise relabel one, and a signer would verify a record they didn't see. The link must be to this repo's own page for the record, at the commit its hidden line names. Its title, and the rest of the issue's text, can still be forged by anyone who can run such a workflow, so the pull request's diff is what to read before merging.
  - **The cost:** after the repo is renamed or moved, what waits is taken off, with a comment, and has to be checked again.
- **Each sign-off passes `okf sign-off`'s checks** (see [How a record is signed off from GitHub](sign-off-from-github.md)): the person has write access and a line in `okf.signers` on the default branch; no one but the bot had changed more than a box before their edit; the row was there before it; the record is still the text the row named; and its cited files are the same as at the row's commit.
  - `verified.at` is the time the person checked the box, so every rebuild writes the same text.
- **An edit that only toggles boxes keeps the issue's trust**, whoever makes it, as the sign-off comment's checkbox does. Any other edit ends it: the next run opens a new issue, and sign-offs checked before that edit still wait.
- **A check that may have come from an out-of-date page signs nothing**: when an edit checks a box that an earlier text had checked, and changes other boxes too, the page may have been opened before that box was taken off.
  - What GitHub does with a check from such a page is unknown: in the test on [#481], on 2026-12-15, GitHub refreshed the open page first. Both outcomes have tests.
  - **One case is left:** an out-of-date page that brings back only that one box reads the same as the person checking it again. The text must still be the one they were shown, so it signs nothing they hadn't checked.
- **A refused check is unchecked, with a comment saying why**, so it isn't tried and reported on each run. Someone who may not sign gets no comment, so no one else can make the run comment. When a read fails, nothing is written, the run fails, and the boxes stay checked for the next.
  - **The same comment can come twice**, accepted as of 2026-12-16: when the refresh that would uncheck the box fails or a newer one replaces it, or when another check's run, queued behind, still names that check in its event. A run can't tell a check the refresh overwrote from one it took off, and losing a check is worse than repeating a comment.
- **An uncheck starts a run too**, so a sign-off its person takes back comes off the pull request.
- **A pull request merged or closed while a run rebuilds it is left so**, and that run opens no other; the next run takes any check still open.
- **Closing the pull request declines what's on it**, and its records are listed again. Merging it needs nothing more: the next refresh finds them verified.
- **At most 100 sign-offs wait at once**, so one run's reads and one commit stay bounded.
- **The job holding the app's key checks nothing out**, and runs okf-tools from npm. It hands `refresh` what waits and what it refused as job outputs, so only one job writes the issue.
  - The app's token has contents and pull requests alone. `GITHUB_TOKEN` reads the issue and comments on it, with the `issues: write` every caller already grants.
  - **Rejected:** a `dashboard` input on `okf-sign-off.yml`, whose job would then ask for `issues: write`, failing every caller that doesn't grant it.
- **This repo's caller, `dashboard.yml`, has the boxes on**, with the latest release from npm, and `ci.yml`'s changeset check skips the branch, since a rebuild would drop a changeset added to it.
- **Not tried on GitHub before it merged**, since GitHub starts an `issues` workflow only from the default branch, whose environment holds the key. The tests run the whole round against a fake GitHub over a real git repo.

## Why

- Records left behind by a merge have no open pull request to verify them on, and the owner reads on a phone, where `okf verify` can't run.
- A sign-off says a person read that text. The one thing on GitHub that a person with write access can't write in another's name is that person's own edit, so it's the only proof used.
- Rebuilding from scratch needs no merge, so there's no conflict to solve, and nothing on the branch to trust.

## Links

- [#208] — the dashboard, and the plan review where the owner picked one pull request and no "verify all" box.
- [#438] — signing a record off from its box, where the owner picked rebuilding the branch on every run.
- [#481] — the scratch issue a check of a box was tried on.
- [How okf dashboard lists the records to verify](dashboard.md)
- [How a record is signed off from GitHub](sign-off-from-github.md)
- [How okf init writes the workflow callers](workflow-callers.md)

[^dashboard-sign-off]: `src/dashboard-sign-off.ts`, the run: the ref check, the issue it reads, the comments and the outputs.

[^dashboard-judge]: `src/dashboard-judge.ts`, every check on a sign-off, and `MAX_WAITING`.

[^dashboard-ticks]: `src/dashboard-ticks.ts`, each check that stands, and the rows as they were at it.

[^dashboard-box]: `src/dashboard-box.ts`, the box, and the edit that only toggles one.

[^standing-lines]: `src/standing-lines.ts`, which names the person, the record, the time and the issue of each sign-off waiting.

[^sign-off-branch]: `src/sign-off-branch.ts`, when the branch is rebuilt, and the pull request opened, updated or closed.

[^github-standing]: `src/github-standing.ts`, the commit through git's data API and the forced ref update.

[^okf-dashboard-workflow]: `.github/workflows/okf-dashboard.yml`, both jobs, their permissions and the outputs between them.

[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#438]: https://github.com/jjloneman/okf-tools/issues/438
[#481]: https://github.com/jjloneman/okf-tools/issues/481
