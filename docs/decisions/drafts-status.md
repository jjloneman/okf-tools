---
type: Decision
title: How the OKF drafts status blocks a merge while drafts wait
description: "With sign-off-comment: true, okf review-comments posts an OKF drafts commit status on the pull request's head with the workflow's GITHUB_TOKEN, failure while a draft the pull request changes waits for a sign-off or /okf leave-draft, success once none does, and error when the run couldn't count, so a ruleset that requires it from GitHub Actions blocks the merge while drafts wait; /okf leave-draft posts it too, once its edit to the sign-off comment reads back with nothing waiting."
tags:
  - comments
  - github-actions
  - okf-check
  - okf-review-comments
  - okf-sign-off
  - pull-requests
  - rulesets
  - verification
sources:
  - id: drafts-status
    resource: ../../src/drafts-status.ts
    title: src/drafts-status.ts, the count and the status's words
  - id: github-client
    resource: ../../src/github-client.ts
    title: src/github-client.ts, which posts the commit status
  - id: leave-draft
    resource: ../../src/leave-draft.ts
    title: src/leave-draft.ts, which posts the status after a leave
  - id: okf-check-yml
    resource: ../../.github/workflows/okf-check.yml
    title: .github/workflows/okf-check.yml, the comments job's permissions
  - id: okf-sign-off-yml
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, which passes OKF_ACTIONS_TOKEN
  - id: review-comments
    resource: ../../src/review-comments.ts
    title: src/review-comments.ts, the early exits that post error
  - id: sign-off-comment-run
    resource: ../../src/sign-off-comment-run.ts
    title: src/sign-off-comment-run.ts, which posts the status after the comment
  - id: sign-off-lines
    resource: ../../src/sign-off-lines.ts
    title: src/sign-off-lines.ts, the left, blocked and unreachable lines
status: draft
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T04:49:14Z }
verified: { by: human:jjloneman, at: 2026-12-11T01:57:38Z }
x-okf-restamp-reason: .github/workflows/okf-check.yml, okf-sign-off.yml, src/review-comments.ts and src/sign-off-comment-run.ts changed
---

# How the OKF drafts status blocks a merge while drafts wait

A draft merged once someone resolved its review thread, which `main`'s ruleset required (see [How okf-check.yml posts drafts as review comments](review-comments.md)). [#326] removes those threads, so something else has to stop a merge while a draft waits. [#328], its second part, adds a commit status for that, and has `/okf leave-draft` record its choice in the sign-off comment rather than a thread.

## Decision

As of 2026-12-11, from `src/drafts-status.ts`[^drafts-status], `src/sign-off-comment-run.ts`[^sign-off-comment-run], `src/review-comments.ts`[^review-comments] and `src/leave-draft.ts`[^leave-draft]:

- **One commit status, `OKF drafts`, on the pull request's head, posted only with `sign-off-comment: true`**[^sign-off-comment-run][^github-client], by the run that writes the sign-off comment, so the status and the comment never disagree on what waits.
  - **Rejected:** a check run, which only a GitHub App can create, so `okf-check.yml` would need an app's secrets on every pull request run.
  - **Rejected:** failing the OKF check itself while a draft waits, since a `/okf leave-draft` comment can't re-run that check, and a required check that fails reads as broken code.
- **It's `failure` while a draft waits, naming how many, and `success` once none does**[^drafts-status]:
  - a draft waits when it's ready to sign off here, or when the pull request changes it and it can't be signed off from the conversation, so a draft out of reach still blocks;
  - a draft left as a draft doesn't wait, by `/okf leave-draft` or, until [#329], a resolved review thread, unless the repo blocks drafts with `okf.drafts: block`, where it still waits, since it can't merge until it's signed off;
  - a pull request that never had a draft gets `success` too, with no comment, so a required status never waits forever;
  - the description says what to do: "N drafts wait for a sign-off or /okf leave-draft.", or "…for a sign-off; this repo blocks drafts.".
- **It's `error` when the run couldn't count**, saying to re-run the OKF check: the pull request, its review threads or its files couldn't be read, or the comment couldn't be read or written[^review-comments][^sign-off-comment-run].
  - A run whose head moved on posts nothing, since the newer run posts its own.
  - A status GitHub refuses fails the job, since a merge would otherwise wait with no word of why.
- **It's posted with the workflow's `GITHUB_TOKEN`**, so it comes from GitHub Actions, whose integration a ruleset can require it from, and no one's own token can post as it, as probed on PR [#337] on 2026-12-11: a ruleset on a scratch branch requiring the status from GitHub Actions left the pull request mergeable with the status a `pull_request` run posted, and blocked it with the same status posted by a person's token.
  - The comments job takes its caller's permissions, so the calling job grants `statuses: write`[^okf-check-yml]; a caller that doesn't sees the job fail, a breaking change.
  - **Rejected:** the sign-off app's token, which only `okf-sign-off.yml`'s environment holds.
- **`/okf leave-draft` posts it too, once it records the choice on the record's line in the sign-off comment**[^leave-draft], as the owner chose on [#328] (see [How a record is left as a draft from GitHub](leave-draft.md)):
  - it edits the comment and posts the status with the job's own `GITHUB_TOKEN`, as `OKF_ACTIONS_TOKEN`[^okf-sign-off-yml], so the comment stays `github-actions[bot]`'s alone and the status is GitHub Actions';
  - it refuses a login a line can't hold, so a record's line never turns unreadable and drops out of the count;
  - it counts from the comment's lines: each ready line not left, plus the comment's `okf-unreachable` count of waiting records with no line, such as one cut for length[^sign-off-lines]; a comment with no such count, from an older okf-check, never reads as nothing waiting;
  - it reads the comment back before it posts, and posts `success` only while the comment is still at the head with nothing waiting; after a `success`, it reads once more and posts the count again when a comments run rewrote the comment meanwhile;
  - **Rejected:** having the comment run alone post the status, as [#303] left the comment to the next CI run, since a merge would then wait on a push no one needs to make.
- **A differential test checks the comments run's count against the summary's waiting count**, and a round-trip test plans a leave from the lines the comment writes, so the run and `/okf leave-draft` count the same records.

## Why

- A required status blocks the merge from where the owner already looks, the pull request's checks, and names what to do, while the threads it replaces cluttered the conversation.
- Requiring it from GitHub Actions means a person's own token can't post it, as the probe showed a status by another token doesn't count.
  - It doesn't stop a person who can push to the repo: until [#329], a pull request's author can resolve their own draft's review thread, which counts as left, and a branch can add a `pull_request` workflow that posts the status, or edits the sign-off comment, with its own `GITHUB_TOKEN`. The status keeps an honest reviewer from merging past a draft, as the review threads did; it isn't a guard against someone with write access.

## Consequences

- A caller of `okf-check.yml` with `sign-off-comment: true` grants `statuses: write`, and a caller of `okf-sign-off.yml` grants `pull-requests: write` and `statuses: write`, both breaking changes.
- The status blocks nothing until a ruleset requires `OKF drafts` from GitHub Actions; this repo's ruleset changes in its own pull request.
- A record cut from the comment for length has no line, so a `left` on it is lost on the run after the cut, and it waits again, failing safe; that takes hundreds of drafts.
- After a comments run posts or replaces the comment, the status links to the pull request, since GitHub's answer to a new comment isn't read; the next run links the comment.
- Until [#329] removes the review threads, a reply `/okf leave-draft` in a thread still resolves it and posts no status, so the next CI run counts that record.

## Links

- [#328] — the issue, where the owner chose the line-based `/okf leave-draft` and the job's `GITHUB_TOKEN`.
- [#326] — removing the review thread for each draft, which this status replaces as the merge gate.
- [#327] — the sign-off comment's hidden lines, which the status counts from.
- [#329] — retiring the threads and thread replies.
- [#303] — `/okf leave-draft`, which first left the comment to the next CI run.
- [#337] — the probe pull request, closed on 2026-12-11.
- [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md) — the comment it counts.

[^drafts-status]: `src/drafts-status.ts`, the count and the status's words.

[^github-client]: `src/github-client.ts`, which posts the commit status.

[^leave-draft]: `src/leave-draft.ts`, which posts the status after a leave.

[^okf-check-yml]: `.github/workflows/okf-check.yml`, the comments job's permissions.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, which passes `OKF_ACTIONS_TOKEN`.

[^review-comments]: `src/review-comments.ts`, the early exits that post `error`.

[^sign-off-comment-run]: `src/sign-off-comment-run.ts`, which posts the status after the comment.

[^sign-off-lines]: `src/sign-off-lines.ts`, the `left`, `blocked` and unreachable lines.

[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#326]: https://github.com/jjloneman/okf-tools/issues/326
[#327]: https://github.com/jjloneman/okf-tools/issues/327
[#328]: https://github.com/jjloneman/okf-tools/issues/328
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#337]: https://github.com/jjloneman/okf-tools/pull/337
