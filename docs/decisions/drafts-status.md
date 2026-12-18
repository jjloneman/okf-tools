---
type: Decision
title: "How the OKF drafts status blocks a merge while drafts wait"
description: "With review-comments: true, okf review-comments posts a ⏳ OKF drafts commit status on the pull request's head with the workflow's GITHUB_TOKEN, failure while a draft the pull request changes waits to be verified or left with /okf leave-draft, success once none does, and error when the run couldn't count, so a ruleset that requires it from GitHub Actions blocks the merge while drafts wait; /okf leave-draft posts it too, once its edit to the sign-off comment reads back with nothing waiting."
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
    title: .github/workflows/okf-check.yml, the comments job's permissions and same-repo condition
  - id: okf-sign-off-yml
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, which passes OKF_ACTIONS_TOKEN
  - id: review-comments
    resource: ../../src/review-comments.ts
    title: src/review-comments.ts, the early exits that post error
  - id: ruleset
    resource: ../../.github/rulesets/main.json
    title: .github/rulesets/main.json, which requires the status by name
  - id: sign-off-comment-run
    resource: ../../src/sign-off-comment-run.ts
    title: src/sign-off-comment-run.ts, which posts the status after the comment
  - id: sign-off-lines
    resource: ../../src/sign-off-lines.ts
    title: src/sign-off-lines.ts, the left, blocked and unreachable lines
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-15T00:08:44Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T03:55:38Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:21:55Z" }
---

# How the OKF drafts status blocks a merge while drafts wait

A draft merged once someone resolved its review thread, which `main`'s ruleset required. [#326] removes those threads, so something else has to stop a merge while a draft waits. [#328], its second part, adds a commit status for that, and has `/okf leave-draft` record its choice in the sign-off comment rather than a thread; [#329], its third, removed the threads on 2026-12-11 (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).

## Decision

As of 2026-12-11, from `src/drafts-status.ts`[^drafts-status], `src/sign-off-comment-run.ts`[^sign-off-comment-run], `src/review-comments.ts`[^review-comments] and `src/leave-draft.ts`[^leave-draft]:

- **One commit status, `⏳ OKF drafts`, on the pull request's head, posted only with `review-comments: true`**, on a same-repo pull request,[^sign-off-comment-run][^github-client], by the run that writes the sign-off comment, so the status and the comment never disagree on what waits.
  - **Rejected:** a check run, which only a GitHub App can create, so `okf-check.yml` would need an app's secrets on every pull request run.
  - **Rejected:** failing the OKF check itself while a draft waits, since a `/okf leave-draft` comment can't re-run that check, and a required check that fails reads as broken code.
- **Its name opens with an emoji, as of [#427] on 2026-12-14, like every other check on a pull request**, such as `🩺 OKF check` and `💬 OKF sign-off comment`; until then it was `OKF drafts`, the one check with none[^drafts-status].
  - **GitHub refuses a commit status whose name holds a character of 4 bytes in UTF-8**, as probed on 2026-12-14 on a commit no branch points to: `📝 OKF drafts` answered 422 "Context doesn't accept 4-byte Unicode", while `⏳`, `⌛`, `✅`, `✍`, `✏️` and `☑`, each a code point of 3 bytes, `✏️` with a U+FE0F after it, were posted. So most emoji, the check runs' `🩺` and `💬` included, can't name a status.
  - ⏳ says what a failing status means, that drafts wait, while GitHub's own mark beside it shows whether it passed; and it shows as an emoji with no variation selector, so the name a ruleset holds can't differ from the posted one by an invisible U+FE0F.
  - **Rejected:** 📝, the sign-off comment's heading's mark, which GitHub refuses, as do 📚 and 🔏; ✏️ and ✍, which show as plain text without an invisible U+FE0F that every ruleset would then have to match; ✅, which reads as passed beside a failing state; and keeping `OKF drafts`, which leaves the one check without an emoji.
  - The owner chose on [#427] a breaking rename in the next release, already a minor, since a ruleset requires the status by its exact name, and no caller outside this repo was found in a GitHub code search that day.
    - **Rejected:** posting both names for one release, which doubles every post and its failure path, shows two rows on every pull request, and still ends in a breaking rename.
    - **Rejected:** a workflow input for the name, defaulting to the old one, which `okf-check.yml` and `okf-sign-off.yml` would both need, where a mismatch silently stops `/okf leave-draft` from clearing the status.
- **It's `failure` while a draft waits, naming how many, and `success` once none does**[^drafts-status]:
  - a draft waits while the pull request changes it, which makes it ready to sign off here; one the pull request doesn't change never counts, since it can't be signed off from the conversation;
  - a draft left as a draft with `/okf leave-draft` doesn't wait, as of [#329] the only way to leave one, unless the repo blocks drafts with `okf.drafts: block`, where it still waits, since it can't merge until it's signed off;
  - a pull request that never had a draft gets `success` too, with no comment, so a required status never waits forever;
  - a record the sign-off comment marks "verify again", as of [#378], never waits, since it's no draft: `T007` notes a cited file's change as a notice, and a branch may merge with one, as [#366] settled, so the comment offers its renewal and the status ignores it[^drafts-status];
    - **Rejected:** counting it until it's verified, which makes a notice block a merge, as `okf check --strict` no longer does; and counting it only for a record the pull request changes, which splits one state into two by where the record is.
  - the description says what to do, as of 2026-12-12 and [#257] with the sign-off comment's one verb, "verify" (see [How okf-tools words what people read](writing.md)): "N drafts to verify or leave with /okf leave-draft.", or "N drafts to verify; this repo blocks drafts.", and "No draft is waiting to be verified." for `success`; until then it said "N drafts wait for a sign-off or /okf leave-draft.", "…for a sign-off; this repo blocks drafts." and "No draft waits for a sign-off.".
- **It's `error` when the run couldn't count**, saying to re-run the OKF check: the pull request or its files couldn't be read, the comment couldn't be read or written, or, as of [#364], GitHub failed the read of a record the comment links, for its title[^review-comments][^sign-off-comment-run].
  - A run whose head moved on posts nothing, since the newer run posts its own.
  - A status GitHub refuses fails the job, since a merge would otherwise wait with no word of why.
- **It's posted with the workflow's `GITHUB_TOKEN`**, so it comes from GitHub Actions, whose integration a ruleset can require it from, and no one's own token can post as it, as probed on PR [#337] on 2026-12-11: a ruleset on a scratch branch requiring the status from GitHub Actions left the pull request mergeable with the status a `pull_request` run posted, and blocked it with the same status posted by a person's token.
  - The comments job declares `statuses: write`, as of [#338] on 2026-12-12, so every calling job grants it[^okf-check-yml]; a caller that doesn't sees the whole run fail before it starts, a breaking change (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).
  - **Rejected:** the sign-off app's token, which only `okf-sign-off.yml`'s environment holds.
- **`/okf leave-draft` posts it too, once it records the choice on the record's line in the sign-off comment**[^leave-draft], as the owner chose on [#328] (see [How a record is left as a draft from GitHub](leave-draft.md)):
  - it edits the comment and posts the status with the job's own `GITHUB_TOKEN`, as `OKF_ACTIONS_TOKEN`[^okf-sign-off-yml], so the comment stays `github-actions[bot]`'s alone and the status is GitHub Actions';
  - it refuses a login a line can't hold, so a record's line never turns unreadable and drops out of the count;
  - it counts from the comment's lines: each ready line not left, plus the comment's `okf-unreachable` count of waiting records with no line, such as one cut for length[^sign-off-lines]; a comment with no such count, from an older okf-check, never reads as nothing waiting;
  - it reads the comment back before it posts, and posts `success` only while the comment is still at the head with nothing waiting; after a `success`, it reads once more and posts the count again when a comments run rewrote the comment meanwhile;
  - **Rejected:** having the comment run alone post the status, as [#303] left the comment to the next CI run, since a merge would then wait on a push no one needs to make.
- **A differential test checks the comments run's count against the count in the comment's heading**, as of 2026-12-12 and [#257], where until then it was the summary's waiting count, and a round-trip test plans a leave from the lines the comment writes, so the run and `/okf leave-draft` count the same records.

## Why

- A required status blocks the merge from where the owner already looks, the pull request's checks, and names what to do, while the threads it replaces cluttered the conversation.
- Requiring it from GitHub Actions means a person's own token can't post it, as the probe showed a status by another token doesn't count.
  - It doesn't stop a person who can push to the repo: a branch can add a `pull_request` workflow that posts the status, or edits the sign-off comment, with its own `GITHUB_TOKEN`. The status keeps an honest reviewer from merging past a draft, as the review threads did; it isn't a guard against someone with write access.

## Consequences

- A caller of `okf-check.yml` grants `statuses: write`, as of [#329] beside `contents: read` and `pull-requests: write`, and as of [#338] with `review-comments` or without, and a caller of `okf-sign-off.yml` grants `pull-requests: write` and `statuses: write`, both breaking changes.
- The status blocks nothing until a ruleset requires `⏳ OKF drafts` from GitHub Actions; this repo's ruleset lists it as of [#329], applied once 0.5.0 is on npm, since `sign-off.yml` runs the released okf, which can't clear a draft from GitHub before then.
  - Its rename in [#427] moved the ruleset right before that pull request merged, not after the release: the pull request's own CI posts only the new name, so under the old ruleset it, and every pull request after it, would wait on a name nothing posts.
  - Until that release is on npm, `sign-off.yml`'s `/okf leave-draft` posts the old name, which the ruleset no longer reads, so re-running the OKF check clears the new one after a leave; a branch cut before the rename merges `main` to post the new name.
  - A test checks that the ruleset file requires the name the runs post[^ruleset].
- **A pull request from a fork never gets the status**, since the comments job runs only on a same-repo pull request[^okf-check-yml] and a fork's token can't post a status, so a ruleset that requires it blocks every pull request from a fork. The owner chose on [#350], on 2026-12-11, to document that, as on [#302] for the comment: the README says to require it only where no fork opens pull requests or a maintainer moves each one into a branch of the repo.
  - **Rejected:** a `pull_request_target` job that posts the status from the changed paths alone, running the default branch's code. Here it passes only a fork's pull request that changes no record and no file a record cites, since this repo's CI ran `okf check --strict`, where until [#366] a cited file's change needed its record re-stamped, and as of 2026-12-11 records cite 168 of the 197 non-test files under `src/`, `.github/` and `scripts/`; any other still needs moving in, and the job would hold a write token on an event a fork opens.
  - **Rejected:** a `workflow_run` job that posts from the fork run's drafts file, since that run uses the fork's own copy of the workflow, so the fork could write a file with no drafts in it.
  - **Rejected:** no longer requiring the status in this repo, which would give up the merge gate on every pull request so far, none from a fork, for forks that haven't come.
- A record cut from the comment for length has no line, so a `left` on it is lost on the run after the cut, and it waits again, failing safe; that takes hundreds of drafts.
- After a comments run posts or replaces the comment, the status links to the pull request, since GitHub's answer to a new comment isn't read; the next run links the comment.

## Links

- [#328] — the issue, where the owner chose the line-based `/okf leave-draft` and the job's `GITHUB_TOKEN`.
- [#326] — removing the review thread for each draft, which this status replaces as the merge gate.
- [#327] — the sign-off comment's hidden lines, which the status counts from.
- [#329] — retiring the threads and thread replies, which made `/okf leave-draft` the only way to leave a draft, and adding the status, then named `OKF drafts`, to this repo's ruleset.
- [#427] — the emoji in the status's name, where the owner chose a breaking rename to `⏳ OKF drafts`.
- [#303] — `/okf leave-draft`, which first left the comment to the next CI run.
- [#337] — the probe pull request, closed on 2026-12-11.
- [#257] — the end-to-end sign-off on a scratch pull request, whose run on 2026-12-12 reworded the status's descriptions, and the sign-off comment's heading it's checked against, with the verb "verify".
- [#350] — a fork's pull request never getting the status, where the owner chose to document it.
- [#302] — the sign-off comment, where the owner chose to document that a fork gets none.
- [#364] — the record titles in the sign-off comment's rows, whose failed read posts `error`.
- [#338] — the comments job declaring `statuses: write` itself, so every caller grants it.
- [How okf-check.yml shows drafts on a pull request](review-comments.md) — the comments job's permissions.
- [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md) — the comment it counts.
- [#366] — `T007` as a notice, so a cited file's change no longer fails `okf check --strict`.
- [#378] — the "verify again" rows, which settled on 2026-12-12 that they never wait.

[^drafts-status]: `src/drafts-status.ts`, the count and the status's words.

[^github-client]: `src/github-client.ts`, which posts the commit status.

[^leave-draft]: `src/leave-draft.ts`, which posts the status after a leave.

[^okf-check-yml]: `.github/workflows/okf-check.yml`, the comments job's permissions and same-repo condition.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, which passes `OKF_ACTIONS_TOKEN`.

[^review-comments]: `src/review-comments.ts`, the early exits that post `error`.

[^ruleset]: `.github/rulesets/main.json`, which requires the status by name.

[^sign-off-comment-run]: `src/sign-off-comment-run.ts`, which posts the status after the comment.

[^sign-off-lines]: `src/sign-off-lines.ts`, the `left`, `blocked` and unreachable lines.

[#257]: https://github.com/jjloneman/okf-tools/issues/257
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#326]: https://github.com/jjloneman/okf-tools/issues/326
[#327]: https://github.com/jjloneman/okf-tools/issues/327
[#328]: https://github.com/jjloneman/okf-tools/issues/328
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#337]: https://github.com/jjloneman/okf-tools/pull/337
[#338]: https://github.com/jjloneman/okf-tools/issues/338
[#350]: https://github.com/jjloneman/okf-tools/issues/350
[#364]: https://github.com/jjloneman/okf-tools/issues/364
[#366]: https://github.com/jjloneman/okf-tools/issues/366
[#378]: https://github.com/jjloneman/okf-tools/issues/378
[#427]: https://github.com/jjloneman/okf-tools/issues/427
