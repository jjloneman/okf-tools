---
type: Decision
title: How a record is left as a draft from GitHub
description: "A /okf leave-draft comment on a pull request, answered by okf-sign-off.yml's commands input and okf sign-off, leaves a pull request's drafts as drafts for a signer who asked: once the same checks a sign-off runs pass, it writes left and the person's login on each record's line in the sign-off comment with the job's own GITHUB_TOKEN, then posts the OKF drafts status, committing nothing; it refuses a record whose line names older text, showed after they asked, or that okf.drafts: block blocks, while a reply in a review thread still resolves the thread."
tags:
  - comments
  - github-actions
  - okf-sign-off
  - pull-requests
  - verification
sources:
  - id: github-threads
    resource: ../../src/github-threads.ts
    title: src/github-threads.ts, the thread reads, the reply and the resolve
  - id: leave-draft
    resource: ../../src/leave-draft.ts
    title: src/leave-draft.ts, the run that edits the comment and posts the status
  - id: leave-draft-lines
    resource: ../../src/leave-draft-lines.ts
    title: src/leave-draft-lines.ts, which records a comment's run leaves
  - id: leave-draft-plan
    resource: ../../src/leave-draft-plan.ts
    title: src/leave-draft-plan.ts, which records a run leaves, and its words
  - id: okf-sign-off-yml
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, the reusable workflow
  - id: review-wording
    resource: ../../src/review-wording.ts
    title: src/review-wording.ts, the note and each review comment's lines
  - id: sign-off-command
    resource: ../../src/sign-off-command.ts
    title: src/sign-off-command.ts, the okf sign-off command
  - id: sign-off-comment-text
    resource: ../../src/sign-off-comment-text.ts
    title: src/sign-off-comment-text.ts, the comment's rows, summary and rewrite
  - id: sign-off-request
    resource: ../../src/sign-off-request.ts
    title: src/sign-off-request.ts, what a comment asks
status: stable
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T04:49:13Z }
verified: { by: human:jjloneman, at: 2026-12-11T04:53:20Z }
---

# How a record is left as a draft from GitHub

A draft merges as one once someone resolves its review thread, and the thread asked them to reply with `📝 Leaving this record as a draft on purpose.` first (see [How okf-check.yml posts drafts as review comments](review-comments.md)). On a phone that is a copy, a paste and a tap in each record's thread, while `/okf verify all` signs every record off from one comment (see [How a record is signed off from GitHub](sign-off-from-github.md)). [#303], filed from [#302], asked for the same one comment to leave them as drafts.

## Decision

As of 2026-12-11, from `src/leave-draft.ts`[^leave-draft], `src/leave-draft-lines.ts`[^leave-draft-lines], `src/leave-draft-plan.ts`[^leave-draft-plan] and `src/sign-off-command.ts`[^sign-off-command]:

- **A new comment whose first line is `/okf leave-draft all`, or `/okf leave-draft` and records, leaves them as drafts**, read as `/okf verify` is: any case, then a space, a tab or the line's end, records split by commas, each path's wrapping backticks dropped, and the rest of the comment the person's, where they can say why[^sign-off-request].
  - `OKF_COMMANDS` lists both commands, and one reader tells them apart, so a reply in a thread, which [#295] added, parses both from one place (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
  - **Rejected:** a word after `/okf verify`, such as `/okf verify --draft`, which a person could mistake for a sign-off.
- **It's answered by `okf-sign-off.yml` with `commands: true`, in the same job**[^okf-sign-off-yml], as the owner chose on [#303]:
  - the job's `if` also starts for a comment that starts with `/okf leave-draft`; it's still a filter, not the guard, and a test reads the prefixes from the workflow and checks every command the parser reads starts the job;
  - a caller's `okf-version` needs a release with the command, and until then an older `okf sign-off` reads the comment as no command and exits `0`;
  - a reply in a thread resolves it with the app's token, which holds the contents write as well as pull requests write that needs (see [How okf-check.yml posts drafts as review comments](review-comments.md)).
  - **Since [#328], a comment's run edits the sign-off comment and posts the `OKF drafts` status with the job's own `GITHUB_TOKEN`**, passed to `okf sign-off` as `OKF_ACTIONS_TOKEN`, with `pull-requests: write` and `statuses: write`: the comment must stay `github-actions[bot]`'s alone for a sign-off to trust it, and a ruleset requires the status from GitHub Actions, whose integration a `GITHUB_TOKEN` status alone carries (see [How the OKF drafts status blocks a merge while drafts wait](drafts-status.md)).
    - The job asked `GITHUB_TOKEN` for nothing until then, so a caller now grants both, a breaking change.
    - `okf sign-off` makes that client only once the signer is checked, so no one else's comment gets the token used for them, and refuses, saying what to grant, when the job passes none.
  - **Rejected:** a new input or workflow, which every caller would have to copy, a breaking change for no gain.
- **Only a signer may ask, by every check a sign-off runs**[^sign-off-command], as the owner chose on [#303]: write access and a line in `okf.signers` on the default branch, a run from the default branch, a first attempt, a comment by its sender, an open pull request in this repo. Leaving a draft is the counterpart of signing it off, so it's the same people's call.
  - **Rejected:** anyone with write access, who can already resolve a thread by hand, since the reply names the person as the one who decided.
- **A comment's record is left by its line in the sign-off comment**[^leave-draft-lines], the anchor a sign-off checks since [#327], as the owner chose on [#328]: the comment is trusted, by its whole edit history, which as of [#332] allows anyone's tick of its checkbox, its line names the record's blob at the head, and the comment showed that line before the command was posted, the same second counting as after.
  - It refuses the whole run when the comment lists the drafts as of an older commit than the pull request's head, saying to try again once the OKF check on the latest commit has run, so no one leaves text they couldn't have read, and no edit lands on a list a newer run is about to replace.
  - It refuses a record whose line says `blocked`, which the comments run writes under `okf.drafts: block`, since it can't merge as a draft: sign it off instead.
  - It refuses a record the head no longer holds as gone, not as changed, and one the comment has no ready line for.
  - It refuses the whole run for a login a line can't hold, so writing it never makes the line unreadable and drops the record from the count.
  - A record whose line already says `left` at its current text counts as left, with no edit, so asking twice does no harm, the reaction is still a thumbs up, and the run still posts the status.
- **It writes `left <login> <comment ID>` on each record's line, in one edit**[^leave-draft][^sign-off-comment-text], with the writers a CI run uses: each record's row becomes "left as a draft by `<login>` in this comment", linking the command, and says to name it with `/okf verify <path>` to sign it off anyway, and the summary's waiting count drops to match.
  - As of [#332], it keeps the comment's checkbox as someone left it, ticked or not, and drops it with its note once every ready line is left, as the next CI run would write it.
  - It refuses when the comment isn't as a CI run wrote it, or when its edit would grow the comment past the 65,536 characters GitHub takes, saying to leave fewer records at once.
  - It then reads the comment back and posts the `OKF drafts` status: `success` only while the comment is still at the head with nothing left waiting, and the count otherwise. After a `success`, it reads the comment once more, and posts the count again when a CI run rewrote it meanwhile, so a stale `success` never stands.
  - A status GitHub refuses fails the run: it reacts with a thumbs down and says on the pull request that the merge may still wait on it.
  - It resolves no review thread, which [#329] retires.
  - **Rejected:** leaving the edit to the next CI run, as [#303] first chose, since a merge blocked by the status would then wait on a push no one needs to make.
- **A reply in a review thread still leaves its record by its threads**[^leave-draft-plan], until [#329]: every open draft thread on it is the bot's, on the file its marker names, names the record's blob at the head, and was posted or last edited before the reply, refusing one whose thread says the repo blocks drafts, read from the thread's own alert[^review-wording]; it posts no status, so the next CI run counts it.
- **A reply's run replies in each thread, then resolves it**[^leave-draft][^github-threads]:
  - the reply is `📝 Leaving this record as a draft on purpose, as <login> asked in this comment.`, the login set as code so no one is mentioned, linking the command's comment, or "on the conversation" when the event gives no link, as the owner chose on [#303]; then a line saying the list on the conversation shows it after the next CI run;
  - the reply leaves the note a person would have, so the thread reads the same either way; resolving it is still what counts;
  - a thread whose last comment already starts with the note this command posts for the same person, as after a run that replied but couldn't resolve, is only resolved, so asking again posts no second note; a note by hand, or for someone else, still gets the reply, so the thread always names who decided. The thread query reads each thread's last comment for this alone, with `comments(last: 1)`;
  - each record's threads are replied in and resolved one at a time, stopping at its first failure, which names the step and says to post the command again; one record's failure never stops the rest.
  - **Rejected:** resolving with no reply, which leaves no word of who chose it or why.
- **It commits nothing**, so it never needs the head to stay where it read it; a push meanwhile gets its own OKF check, whose new thread is open again.
- **Its comment and reaction follow a sign-off's**[^leave-draft]: a comment on the pull request lists what was left and what wasn't, with why, only when something wasn't; a request with no records, or both records and `all`, or `all` with no ready line, is refused in one comment; the run reacts with a thumbs up when every record asked for was left and the status posted, a thumbs down otherwise; and it exits `0` when it left any record and posted the status.
- **`/okf verify all` passes over a record left on its line, while naming it signs it**, unless it was left at or after the second the person asked, so no one overrides a choice they couldn't have seen (see [How a record is signed off from GitHub](sign-off-from-github.md)).
- **Each review thread offers its record's `/okf leave-draft <path>` line**, in a code block under its draft step, with the reply by hand still beside it, and the sign-off comment offers `/okf leave-draft all`, both only with someone in `okf.signers` and never under `okf.drafts: block`[^review-wording].

## Why

- One comment on a phone now settles every draft either way, so a pull request never waits on someone tapping through each thread.
- Running every sign-off check means `/okf leave-draft` adds no way to let a record through that `/okf verify` wouldn't, and names who decided in the thread, as the hand-written reply never did.

## Consequences

- This repo's caller, `sign-off.yml`, runs the latest okf-tools from npm, so the command works here only once a release ships it.
- A record left this way still merges as a draft, and a check run with `--strict` still fails until it's signed off.
- As of 2026-12-10, a reply `/okf leave-draft` in the record's own thread leaves it too, by the same plan, its note linking the reply (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).

## Links

- [#303] — the issue, where the owner chose signers only, the app's token in the same job, the reply naming the person, and the sign-off comment's commit.
- [#332] — the checkbox, whose tick the sign-off comment's trust allows, and which `/okf leave-draft` keeps or drops.
- [#328] — the `OKF drafts` status, where the owner chose to have a comment's run write `left` on the sign-off comment's line with the job's `GITHUB_TOKEN`, edited at once.
- [#329] — retiring the review threads, after which a reply no longer resolves one.
- [#302] — the sign-off comment, which filed this.
- [#327] — moving what a sign-off checks to the sign-off comment, while leaving a draft still goes by its threads.
- [#295] — a reply in a thread that asks, which reuses this plan.
- [#226] — the `/okf verify` comment this reads like.
- [#210] — the tracker for signing off from GitHub.

[^github-threads]: `src/github-threads.ts`, the thread reads, the reply and the resolve.

[^leave-draft]: `src/leave-draft.ts`, the run that edits the comment and posts the status.

[^leave-draft-lines]: `src/leave-draft-lines.ts`, which records a comment's run leaves.

[^leave-draft-plan]: `src/leave-draft-plan.ts`, which records a run leaves, and its words.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, the reusable workflow.

[^review-wording]: `src/review-wording.ts`, the note and each review comment's lines.

[^sign-off-comment-text]: `src/sign-off-comment-text.ts`, the comment's rows, summary and rewrite.

[^sign-off-command]: `src/sign-off-command.ts`, the `okf sign-off` command.

[^sign-off-request]: `src/sign-off-request.ts`, what a comment asks.

[#210]: https://github.com/jjloneman/okf-tools/issues/210
[#226]: https://github.com/jjloneman/okf-tools/issues/226
[#295]: https://github.com/jjloneman/okf-tools/issues/295
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#327]: https://github.com/jjloneman/okf-tools/issues/327
[#328]: https://github.com/jjloneman/okf-tools/issues/328
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#332]: https://github.com/jjloneman/okf-tools/issues/332
