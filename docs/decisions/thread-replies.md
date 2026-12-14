---
type: Decision
title: "How okf-sign-off.yml answers a reply in a review thread"
description: "With thread-replies: true, a /okf verify or /okf leave-draft reply in a draft's review thread signs off or leaves that thread's record: a caller's relay workflow on pull_request_review_comment, which holds no secrets, ends, and its workflow_run starts the default branch's okf-sign-off.yml, whose okf sign-off reads only what GitHub wrote of the relay's run, finds that person's new, unedited replies in okf-check's threads through GitHub's API, answers each in its thread, and reacts to it."
tags:
  - comments
  - github-actions
  - okf-sign-off
  - pull-requests
  - verification
sources:
  - id: answer-replies
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/src/answer-replies.ts
    title: src/answer-replies.ts, the run that answers the replies
  - id: github-threads
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/src/github-threads.ts
    title: src/github-threads.ts, the thread query, with each reply
  - id: okf-check-yml
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/.github/workflows/okf-check.yml
    title: .github/workflows/okf-check.yml, its thread-replies input
  - id: okf-sign-off-yml
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, its thread-replies input and job if
  - id: review-wording
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/src/review-wording.ts
    title: src/review-wording.ts, each review comment's steps
  - id: sign-off-relay-yml
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/.github/workflows/sign-off-relay.yml
    title: .github/workflows/sign-off-relay.yml, this repo's relay
  - id: sign-off-reply
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/src/sign-off-reply.ts
    title: src/sign-off-reply.ts, which replies a run answers
  - id: sign-off-request
    resource: https://github.com/jjloneman/okf-tools/blob/23326be7c1f656863428d20090830762e5d24da1/src/sign-off-request.ts
    title: src/sign-off-request.ts, what a relay run asks
status: deprecated
superseded_by: /review-comments.md
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-11T17:39:27Z" }
verified: { by: "human:jjloneman", at: "2026-12-11T18:15:00Z" }
---

# How okf-sign-off.yml answers a reply in a review thread

> **Deprecated as of 2026-12-11:** [#329] removed `okf-check.yml`'s review thread for each draft, and with it the reply, the relay workflow and both `thread-replies` inputs; a draft is signed off or left from the one sign-off comment instead (see [How okf-check.yml shows drafts on a pull request](review-comments.md)). Its sources link to the files as they were at `23326be`, before the removal. The rest of this record is kept as written.

## Context

Each draft's review thread is where its record is read, but signing it off meant leaving the thread and posting `/okf verify <path>` on the conversation (see [How a record is signed off from GitHub](sign-off-from-github.md)). [#295] asked for a reply of `/okf verify` in the thread itself, the one-step phone action [#210] tracks, which names its record by its thread, so there's no path to type or copy.

A reply runs on `pull_request_review_comment`, which GitHub starts from `refs/pull/<n>/merge`. A probe on 2026-12-10 had the `main`-only `okf-sign-off` environment refuse that run, saying the merge ref "is not allowed to deploy", so the run that holds the app's key can't be the reply's own.

## Decision

As of 2026-12-10, from `src/sign-off-request.ts`[^sign-off-request], `src/sign-off-reply.ts`[^sign-off-reply] and `src/answer-replies.ts`[^answer-replies]:

- **A relay hands the reply to the default branch through `workflow_run`**, as the owner chose on [#295]:
  - the caller keeps a second workflow on `pull_request_review_comment` that holds no secrets, asks for no permissions and does nothing[^sign-off-relay-yml]; its run ending starts the caller's `workflow_run`, which GitHub runs from the default branch's copy, as it does `issue_comment`;
  - the relay's `if` runs its job only for a comment that opens with `/okf `, so other review comments end skipped and start no sign-off, since a run whose only job was skipped concludes `skipped`, as a probe on 2026-12-10 showed; that saves runs and isn't a guard, since a pull request can change its own copy;
  - `okf sign-off` reads only what GitHub wrote of the relay's run: its event, its conclusion, its actor and the actor's type, the one pull request it names, from a branch of this repo, and when it was created; never anything the run itself wrote, such as an artifact or its `run-name`, which the branch controls[^sign-off-request];
  - a relay run that was re-run, or that someone other than its actor started, is refused, as a comment's re-run is: a probe on 2026-12-10 showed a re-run keeps the run's ID and creation time and counts up `run_attempt`, and GitHub's docs say it keeps the first run's actor, while `triggering_actor` names who re-ran it.
  - **Rejected:** letting `refs/pull/*/merge` deploy to the environment, which would hand the app's key to the pull request's own copy of the workflow.
  - **Rejected:** passing the reply in an artifact or the run's name, which the branch's copy of the relay writes.
- **The run finds the replies itself, through the review threads it already reads**[^github-threads][^sign-off-reply]: each of the relay actor's replies, by account ID, in a thread `review-comments` started, whose first line is `/okf verify` or `/okf leave-draft`, that no one edited (`lastEditedAt` is null), that showed (`publishedAt`, a review's submit time) no later than the relay run was created and no earlier than ten minutes before, and that the app hasn't reacted to.
  - Every such reply counts, oldest first, so a run that a newer reply's run of the same person's replaced, which answers nothing, loses no reply, and a submitted review's several replies are answered in one run. Reply runs get a concurrency group of their own, since a comment's or manual run, which never answers replies, would otherwise replace a waiting reply's run and drop its reply, as the review of [#295] found.
    - The trade-off: one person's reply run and comment run can now overlap, as two people's runs already could, so a `/okf leave-draft` reply and a `/okf verify` comment on one record, run together, can both act; a sign-off commits only over the head it read, but leaving a draft commits nothing.
  - The app's reaction marks a reply answered, so a later run never answers it twice; probes on 2026-12-10 showed a reaction and a resolve leave a comment's REST `updated_at` alone, while an edit moves it, and that `lastEditedAt` stays null through a review's submit and a push that outdates the thread; another, during the review of [#295], showed an installation token, as the app's is, reads `viewerHasReacted` true for its own reaction alone.
  - A bot's reply never starts the job, since its relay run's actor is a bot, so the app's own replies start nothing.
  - **Rejected:** the relay's comment ID, which the run can't read without trusting the branch's relay.
- **A reply asks for its own thread's record alone**, at the text that thread shows: a `/okf leave-draft` reply is planned by the plan a comment leaves by, with every thread on the record[^answer-replies].
  - As of [#327], a `/okf verify` reply needs its own thread to be an open draft thread, edited by no one but the bot, whose marker names the record's blob at the head and whose comment was posted or last edited before the reply, so a reply in an older thread never signs text a newer one shows; then it's planned by the test a comment signs by, against the sign-off comment's hidden line for the record, so it signs only what both show (see [How a record is signed off from GitHub](sign-off-from-github.md)).
  - A reply on a pull request with no sign-off comment, or whose comment doesn't list the record, is refused in its thread, saying why.
  - A reply that names records after the command, such as `/okf verify all`, is refused in its thread, so a reply never signs something its thread doesn't show.
  - Every record the replies sign goes in one commit, over the head the run read, so two replies don't race for the head.
  - A `/okf verify` reply's record is refused in its thread when a file it cites changed after its thread's comment was written, as a comment's is, since both go through `signPlanned` (see [How a record is signed off from GitHub](sign-off-from-github.md)).
  - A record one run's replies ask both to sign off and to leave as a draft gets neither, and each of those replies is refused in its thread, since the run can't tell which the person meant, as the review of [#295] found it would otherwise do both.
    - **Rejected:** letting the newest reply win, which needs a tie rule, since a submitted review's replies share one `publishedAt`.
- **It answers in the thread, never on the conversation**[^answer-replies]: a refusal is a reply in the thread it answers, worded as the conversation's comment for the same command is, and every reply gets a thumbs up when its record was done and a thumbs down otherwise. The run exits `0` when any reply's record was done.
- **Each way is opt-in, as `thread-replies`, off by default, on both reusable workflows**[^okf-sign-off-yml][^okf-check-yml], so a caller changes nothing until it adds the relay: a patch, not a breaking change.
  - `okf-sign-off.yml`'s job `if` starts for a `workflow_run` of a review comment's relay run that succeeded and whose actor is a person; its concurrency group keys a reply's run by the actor's ID and the pull request, as a comment's run is keyed by its sender, apart from the comment and manual runs.
  - `okf-check.yml` passes `--thread-replies` with `--sign-off-comment`, so each review comment says to reply `/okf verify` or `/okf leave-draft` in the thread first, and keeps the line to post as the other way[^review-wording]. A test reads each offered reply back through the reply reader, as its thread's own record.
- **A thread names its record with no path typed**, as a top-level `/okf verify` already trusts it to: a branch's workflow can post a thread as `github-actions[bot]`, but the record must still pass every check a comment's sign-off runs, at its text at the head.

## Why

- A reply where the record is read is one step on a phone, with nothing to copy.
- The relay holds nothing worth taking, and the run that holds the key reads only GitHub's own record of who replied and when, so changing the relay on a branch can't make the app sign anything a reply didn't ask for.

## Consequences

- Every review comment that opens with `/okf ` starts a default-branch run that mints the app's token, as every command comment does on the conversation, which ends quietly when no reply asks anything.
- A sign-off is tied to the commit the sign-off comment's line names too, as [#317] settled and [#327] moved, so the thread can still offer the reply for a record the run then refuses, once a file it cites changed.
- [#326] removes the review threads, and with them the reply; until then a reply needs `sign-off-comment: true` as well.
- This repo's `sign-off.yml` turns `thread-replies` on now, but runs the latest okf-tools from npm, so replies work here only once a release ships it; `ci.yml`'s `okf-check.yml` call keeps `thread-replies` off until then, so no thread offers a reply that nothing answers.

## Links

- [#295] — the issue, where the owner chose the relay, the reply pick, both inputs off by default, and the commit tie split out.
- [#317] — tying a sign-off to the commit its thread was written for, settled on 2026-12-10 for replies and comments alike.
- [#226] — the `/okf verify` comment a reply reads like, where a reply was first planned.
- [#303] — the `/okf leave-draft` comment a reply reuses.
- [#302] — the sign-off comment, whose lines each thread gives.
- [#326] — removing the review threads, and the reply with them.
- [#327] — checking a reply against the sign-off comment's line as well as its thread, settled on 2026-12-10.
- [#210] — the tracker for signing off from GitHub.
- [#329] — removing the review threads, the reply and the relay, which deprecated this record.

[^answer-replies]: `src/answer-replies.ts`, the run that answers the replies.

[^github-threads]: `src/github-threads.ts`, the thread query, with each reply.

[^okf-check-yml]: `.github/workflows/okf-check.yml`, its `thread-replies` input.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, its `thread-replies` input and job `if`.

[^review-wording]: `src/review-wording.ts`, each review comment's steps.

[^sign-off-relay-yml]: `.github/workflows/sign-off-relay.yml`, this repo's relay.

[^sign-off-reply]: `src/sign-off-reply.ts`, which replies a run answers.

[^sign-off-request]: `src/sign-off-request.ts`, what a relay run asks.

[#210]: https://github.com/jjloneman/okf-tools/issues/210
[#226]: https://github.com/jjloneman/okf-tools/issues/226
[#295]: https://github.com/jjloneman/okf-tools/issues/295
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#317]: https://github.com/jjloneman/okf-tools/issues/317
[#326]: https://github.com/jjloneman/okf-tools/issues/326
[#327]: https://github.com/jjloneman/okf-tools/issues/327
[#329]: https://github.com/jjloneman/okf-tools/issues/329
