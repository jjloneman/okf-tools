---
type: Decision
title: How okf-check.yml keeps a sign-off comment on the pull request
description: "With `sign-off-comment: true`, `okf review-comments --sign-off-comment` keeps one comment on a same-repo pull request's conversation, posted by the workflow's `GITHUB_TOKEN`, that lists each draft record with where it stands and gives `/okf verify all` and `/okf leave-draft all` to post, with who can, read from `okf.signers` on the default branch, as of the commit it names, with a hidden line for each record ready to sign off that a sign-off from GitHub checks, trusted only while no one but the bot ever edited the comment, and replaced once someone did; it adds to the review threads, and each thread gives its record's own lines."
tags:
  - comments
  - github-actions
  - okf-check
  - okf-review-comments
  - okf-sign-off
  - pull-requests
  - verification
sources:
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which lists okf.signers
  - id: github-comments
    resource: ../../src/github-comments.ts
    title: src/github-comments.ts, the comments on the conversation
  - id: github-files
    resource: ../../src/github-files.ts
    title: src/github-files.ts, the changed files and which are removed
  - id: okf-check-yml
    resource: ../../.github/workflows/okf-check.yml
    title: .github/workflows/okf-check.yml, the reusable workflow
  - id: review-comments
    resource: ../../src/review-comments.ts
    title: src/review-comments.ts, the okf review-comments command
  - id: review-wording
    resource: ../../src/review-wording.ts
    title: src/review-wording.ts, each review comment's text
  - id: sign-off-comment
    resource: ../../src/sign-off-comment.ts
    title: src/sign-off-comment.ts, the comment's plan and text
  - id: sign-off-comment-run
    resource: ../../src/sign-off-comment-run.ts
    title: src/sign-off-comment-run.ts, which posts, edits or replaces the comment
  - id: sign-off-lines
    resource: ../../src/sign-off-lines.ts
    title: src/sign-off-lines.ts, the comment's hidden lines, written and read back
  - id: sign-off-plan
    resource: ../../src/sign-off-plan.ts
    title: src/sign-off-plan.ts, which records a run signs
  - id: sign-off-request
    resource: ../../src/sign-off-request.ts
    title: src/sign-off-request.ts, which writes a record's /okf verify line
  - id: sign-off-states
    resource: ../../src/sign-off-states.ts
    title: src/sign-off-states.ts, where each record stands, from the threads
status: stable
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T00:18:43Z }
verified: { by: human:jjloneman, at: 2026-12-11T00:21:42Z }
---

# How okf-check.yml keeps a sign-off comment on the pull request

`/okf verify` signs a pull request's drafts off from a comment (see [How a record is signed off from GitHub](sign-off-from-github.md)), but nothing on the pull request said so: a reviewer had to know the command, type a record's path by hand, and know which records a comment could sign. [#302] asked for one comment, kept up to date, that lists them and says how.

## Decision

As of 2026-12-10, from `.github/workflows/okf-check.yml`[^okf-check-yml], `src/review-comments.ts`[^review-comments] and `src/sign-off-comment.ts`[^sign-off-comment]:

- **An input of `okf-check.yml`, `sign-off-comment`, off by default, which needs `review-comments: true`**, and passes `--sign-off-comment` to `okf review-comments`[^okf-check-yml].
  - The comments job already reads the threads and runs on the pull request's every push, the sign-off commit's included, so the comment follows each change with no new job or trigger.
  - **Rejected:** an input of `okf-sign-off.yml`. That workflow runs only when someone asks to sign, so the comment would never appear before the first command, which is when it's needed.
- **It's posted with the workflow's `GITHUB_TOKEN`, as `github-actions[bot]`**, as the review comments are, so it needs no permission they don't, as the owner chose on [#302].
  - A repo that never set up `okf-sign-off.yml` with `commands: true` should leave `okf.signers` empty, or not turn the comment on: with no one in `okf.signers`, the comment gives the terminal step alone, but with anyone named it asks for a `/okf verify` comment that nothing would answer.
  - **Rejected:** the sign-off app's token, which only `okf-sign-off.yml`'s environment holds, so `okf-check.yml` would need its secrets on every pull request run, including runs from branches the environment exists to keep them from.
- **It adds to the review threads, and never replaces them**, as the owner chose on [#302]: resolving a thread is how a draft is left as a draft on purpose, and a record is ready to sign off here only while its thread is open at its text.
- **It's what a sign-off from GitHub checks**, as [#327] settled on 2026-12-10, since [#326] removes the threads: a hidden line for each record ready to sign off, `<!-- okf-draft: <path> <blob> <commit> -->`, its path percent-encoded, and one naming the commit the list is as of, `<!-- okf-head: <commit> -->`, go before the marker, and `/okf verify` signs only what a line names, from when the comment first showed it[^sign-off-lines][^sign-off-plan].
  - A record's line keeps the commit an earlier run's line names while the record's blob is the same, so the commit moves only with the record's text, and the sign-off compares the record's cited files with the commit the comment first listed that text at.
  - **Every other draft in the diff gets a listed line**, `<!-- okf-listed: <path> <blob> <commit> -->`, which no sign-off reads, so a record whose thread was resolved, then unresolved, keeps its commit too, as the review of [#327] found it would otherwise lose it and come back naming the head, past a cited file's change.
    - **Rejected:** taking the commit from the record's review thread, which [#326] removes.
    - **Rejected:** letting the commit move to the head, which steps past the check [#317] added.
  - The rows and the lines come from one function, so no line names a record the comment doesn't list, and a record past the size cut loses both; one that comes back names the head, a limit accepted since the cut takes hundreds of records.
  - Only whole lines are read, so a record named like a line can't pass for one.
  - The sign-off trusts the comment only while no one but the bot ever wrote it, by its whole edit history (see [How a record is signed off from GitHub](sign-off-from-github.md)). **A comment someone else edited is replaced**: the next run posts a new one, then edits the old one to say it was replaced, dropping its marker, so a failure between the two leaves the newest, trusted one for the next run to find[^sign-off-comment-run].
    - The new one keeps the commits of the newest revision only the bot wrote, before the first edit by anyone else, never a line someone else wrote, passing over a revision of the bot's whose text was deleted, so an edit alone can't move a record's commit to the head; deleting the text of the bot's revisions before the edit still can, when the newest one left doesn't list the record, a limit the review of [#327] accepted, since what was deleted can't be read[^sign-off-lines].
  - **Rejected:** editing an untrusted comment back, whose history would still hold the other person's edit, so no sign-off would ever trust it again.
- **A pull request from a fork gets no comment**, as it gets no review threads, since its token can't write; the owner chose on [#302] to document that rather than work around it.
- **Each record is listed once, by path, linked to its file in the diff**, and says where it stands[^sign-off-comment][^sign-off-states]:
  - **ready to sign off here**, "needs a sign-off" or "needs a new sign-off: it changed after its last one", when its thread is open, trusted and names its blob at the head, and only such a record gets a hidden line;
    - it doesn't read the files a record cites, which only the sign-off run compares with the commit its line names, so a record whose cited files changed since is still listed as ready, and the run then refuses it, as [#317] accepted;
  - **left as a draft** when that thread is resolved, saying to unresolve it first to sign it off from here, since `/okf verify all` skips it;
  - **can't be signed off from this conversation** when it has no current thread, as for a draft the pull request doesn't change, with the terminal step;
  - **✅ no longer a draft**, or **no longer in this pull request**, for a record an earlier run reported, so the list shows what was done; a record is no longer in the pull request once its diff doesn't hold it, or GitHub lists it as removed, since a removed file's blob is the base branch's[^github-files].
  - A record under `okf.drafts: block` adds that it can't merge until it's signed off.
  - A test plans `/okf verify all` from the lines of the comment a run posts, read back as a sign-off reads them, and `/okf leave-draft all` against the comment's own states, across every way a thread can stand, and checks they agree, so the comment never offers a record either command would refuse at the commit it lists them at.
  - **Its summary line says the list is as of that commit**, linked, as of 2026-12-10 and [#303]: the list is the comments job's view at that push, and nothing edits it between pushes, so a record left or signed off since shows as it was until the next CI run, as the owner chose on [#303].
- **It gives the command to post**, in a code block to copy, only when someone in `okf.signers` on the default branch could post it[^config]:
  - `/okf verify all`, then a line saying each record's own line is in its review comment, then the terminal step, `okf verify` and push;
  - then, as of 2026-12-10, `/okf leave-draft all`, to leave them as drafts instead, saying each review comment gives its record's own line too; left out under `okf.drafts: block`, since a blocked draft can't merge as one (see [How a record is left as a draft from GitHub](leave-draft.md));
  - **who can**, each login set as code so no one is mentioned, and that they need write access, for both commands;
  - a last line saying the next CI run, on the next push, updates the comment, so a record left with `/okf leave-draft` shows there then;
  - with no one in `okf.signers`, the terminal step alone, since a command no one may post would only be refused.
  - It reads `okf.signers` at the default branch's commit, as `okf sign-off` does, never the pull request's, so a pull request can't change who the comment names.
- **Each review thread gives its own record's `/okf verify <path>` line too**, in a code block under its sign-off step, saying to post it as a new comment on the conversation, not a reply, as the owner chose on [#302][^review-wording].
  - As of 2026-12-10, its draft step gives the record's `/okf leave-draft <path>` line the same way, still offering the reply by hand beside it, and a thread under `okf.drafts: block`, which has no draft step, gets none.
  - Only under `--sign-off-comment`, and only with someone in `okf.signers`, so a repo that never turned the command on isn't told to use it.
  - The line is written only when the comment command reads it back as that record alone[^sign-off-request]: a path with a comma, a backtick, a control character, white space at either end, or the word `all` gets no line, and the step says to run `okf verify`.
  - A resolved thread's report drops its steps, so the line goes with them.
  - When `okf.signers` can't be read, a thread for the record's current text keeps its wording, rather than flip between runs: `/okf verify` refuses a thread edited after the command was posted, so a rewording would refuse a pending command.
  - As of 2026-12-10, with `thread-replies: true` too, each step says to reply `/okf verify` or `/okf leave-draft` in the thread first, and keeps the line to post as the other way, for a caller whose `okf-sign-off.yml` answers replies (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
- **One comment for each pull request, edited in place**: a later run finds it by its hidden marker, `<!-- okf-check: sign-off-comment -->`, on its last line, in the newest comment by the bot that holds it, reading every page of the conversation's comments, so no one else's comment can stand in for it[^github-comments].
  - It's first posted once a draft the pull request changes is reported, and never on one that never had any; a draft it doesn't change, such as a record in scope for citing a changed file, is listed once there's a comment, but posts none on its own.
  - **The threads it lists are the run's own, after its actions**: those it read at the start, with each post, edit and resolve GitHub took applied, never read back, since a read right after a write can miss the thread just posted[^sign-off-states].
  - **Once nothing is waiting**, it says so with a ✅, the commit it checked, linked, and when, in words to the minute in UTC, and keeps the rows that say what happened to each record.
  - A run that would change only that time leaves the comment alone, so a quiet push doesn't edit it.
  - The rows, with their lines, are cut at 60,000 characters, under GitHub's limit of 65,536, with a line counting the rest, so the head line and the marker are never lost.
  - A comment that can't be read or posted prints why and leaves the run passing, as a review comment GitHub refuses does.

## Why

- A reviewer on a phone can sign the drafts off, or leave them as drafts, by copying one line, without knowing the command or a path.
- A sign-off checks the comment the reviewer reads, by lines only the bot wrote, so moving off the threads adds no way to sign something the comment never showed.

## Consequences

- A caller turns it on with `sign-off-comment: true` beside `review-comments: true`, and needs a version of okf-tools with `okf review-comments --sign-off-comment`; as of [#327], a caller of `okf-sign-off.yml` needs it, and a comment an older okf-check wrote has no lines, so it signs nothing until the OKF check runs again.
- This repo's own pull requests run it first, as `ci.yml`'s `okf` job calls `okf-check.yml` from the same commit.

## Links

- [#302] — the issue: the comment, its identity, the threads kept, forks, and the line in each thread.
- [#210] — the tracker for signing off from GitHub.
- [#207] — the approve step, a non-required check.
- [#295] — a reply in a thread that signs it off, which `thread-replies` offers.
- [#303] — `/okf leave-draft`, filed from [#302], which added its lines here and the commit the list is as of.
- [#317] — the sign-off's check on what a record cites, which this list doesn't make.
- [#326] — removing the review thread for each draft, which made this comment what a sign-off checks.
- [#327] — the hidden lines and the trust in the comment's edit history, settled on 2026-12-10.
- [#208] — a dashboard of drafts across pull requests, out of scope here.
- [How a record is signed off from GitHub](sign-off-from-github.md) — what `/okf verify` signs.
- [How a record is left as a draft from GitHub](leave-draft.md) — what `/okf leave-draft` leaves.
- [How okf-check.yml posts drafts as review comments](review-comments.md) — the threads it lists.

[^okf-check-yml]: `.github/workflows/okf-check.yml`, the reusable workflow.

[^review-comments]: `src/review-comments.ts`, the `okf review-comments` command.

[^sign-off-comment]: `src/sign-off-comment.ts`, the comment's plan and text.

[^sign-off-comment-run]: `src/sign-off-comment-run.ts`, which posts, edits or replaces the comment.

[^sign-off-plan]: `src/sign-off-plan.ts`, which records a run signs.

[^sign-off-lines]: `src/sign-off-lines.ts`, the comment's hidden lines, written and read back.

[^config]: `src/config.ts`, which lists `okf.signers`.

[^review-wording]: `src/review-wording.ts`, each review comment's text.

[^sign-off-request]: `src/sign-off-request.ts`, which writes a record's `/okf verify` line.

[^sign-off-states]: `src/sign-off-states.ts`, where each record stands, from the threads.

[^github-comments]: `src/github-comments.ts`, the comments on the conversation.

[^github-files]: `src/github-files.ts`, the changed files and which are removed.

[#207]: https://github.com/jjloneman/okf-tools/issues/207
[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#210]: https://github.com/jjloneman/okf-tools/issues/210
[#295]: https://github.com/jjloneman/okf-tools/issues/295
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#317]: https://github.com/jjloneman/okf-tools/issues/317
[#326]: https://github.com/jjloneman/okf-tools/issues/326
[#327]: https://github.com/jjloneman/okf-tools/issues/327
