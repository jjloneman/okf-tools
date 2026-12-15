---
type: Decision
title: "How a record is left as a draft from GitHub"
description: "A /okf leave-draft comment on a pull request, answered by okf-sign-off.yml's commands input and okf sign-off, leaves a pull request's drafts as drafts for a signer who asked: once the same checks a sign-off runs pass, it writes left and the person's login on each record's line in the sign-off comment with the job's own GITHUB_TOKEN, then posts the ⏳ OKF drafts status, committing nothing; it refuses a record whose line names older text, showed after they asked, or that okf.drafts: block blocks; it's the only way to leave a draft from GitHub, since review threads went in 0.5.0."
tags:
  - comments
  - github-actions
  - okf-sign-off
  - pull-requests
  - verification
sources:
  - id: leave-draft
    resource: ../../src/leave-draft.ts
    title: src/leave-draft.ts, the run that edits the comment and posts the status
  - id: leave-draft-lines
    resource: ../../src/leave-draft-lines.ts
    title: src/leave-draft-lines.ts, which records a run leaves, and its comment's words
  - id: okf-sign-off-yml
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, the reusable workflow
  - id: sign-off-command
    resource: ../../src/sign-off-command.ts
    title: src/sign-off-command.ts, the okf sign-off command
  - id: sign-off-comment-rows
    resource: ../../src/sign-off-comment-rows.ts
    title: src/sign-off-comment-rows.ts, the comment's rows
  - id: sign-off-comment-steps
    resource: ../../src/sign-off-comment-steps.ts
    title: src/sign-off-comment-steps.ts, the comment's heading, the line under it and its steps
  - id: sign-off-comment-text
    resource: ../../src/sign-off-comment-text.ts
    title: src/sign-off-comment-text.ts, the comment's text and its rewrite
  - id: sign-off-request
    resource: ../../src/sign-off-request.ts
    title: src/sign-off-request.ts, what a comment asks
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-15T00:08:44Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T03:55:38Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
---

# How a record is left as a draft from GitHub

A draft merged as one once someone resolved its review thread, and the thread asked them to reply with `📝 Leaving this record as a draft on purpose.` first (see [How okf-check.yml shows drafts on a pull request](review-comments.md)). On a phone that was a copy, a paste and a tap in each record's thread, while `/okf verify all` signs every record off from one comment (see [How a record is signed off from GitHub](sign-off-from-github.md)). [#303], filed from [#302], asked for the same one comment to leave them as drafts.

## Decision

As of 2026-12-11, from `src/leave-draft.ts`[^leave-draft], `src/leave-draft-lines.ts`[^leave-draft-lines] and `src/sign-off-command.ts`[^sign-off-command]:

- **A new comment whose first line is `/okf leave-draft all`, or `/okf leave-draft` and records, leaves them as drafts**, read as `/okf verify` is: any case, then a space, a tab or the line's end, records split by commas, each path's wrapping backticks dropped, and the rest of the comment the person's, where they can say why[^sign-off-request].
  - `OKF_COMMANDS` lists both commands, and one reader tells them apart.
  - **Rejected:** a word after `/okf verify`, such as `/okf verify --draft`, which a person could mistake for a sign-off.
- **It's answered by `okf-sign-off.yml` with `commands: true`, in the same job**[^okf-sign-off-yml], as the owner chose on [#303]:
  - the job's `if` also starts for a comment that starts with `/okf leave-draft`; it's still a filter, not the guard, and a test reads the prefixes from the workflow and checks every command the parser reads starts the job;
  - a caller's `okf-version` needs a release with the command, and until then an older `okf sign-off` reads the comment as no command and exits `0`;
  - **Since [#328], a comment's run edits the sign-off comment and posts the `⏳ OKF drafts` status with the job's own `GITHUB_TOKEN`**, passed to `okf sign-off` as `OKF_ACTIONS_TOKEN`, with `pull-requests: write` and `statuses: write`: the comment must stay `github-actions[bot]`'s alone for a sign-off to trust it, and a ruleset requires the status from GitHub Actions, whose integration a `GITHUB_TOKEN` status alone carries (see [How the OKF drafts status blocks a merge while drafts wait](drafts-status.md)).
    - The job asked `GITHUB_TOKEN` for nothing until then, so a caller now grants both, a breaking change.
    - `okf sign-off` makes that client only once the signer is checked, so no one else's comment gets the token used for them, and refuses, saying what to grant, when the job passes none.
  - **Rejected:** a new input or workflow, which every caller would have to copy, a breaking change for no gain.
- **Only a signer may ask, by every check a sign-off runs**[^sign-off-command], as the owner chose on [#303]: write access and a line in `okf.signers` on the default branch, a run from the default branch, a first attempt, a comment by its sender, an open pull request in this repo. Leaving a draft is the counterpart of signing it off, so it's the same people's call.
  - **Rejected:** anyone with write access, since the record's row names the person as the one who decided.
- **A comment's record is left by its line in the sign-off comment**[^leave-draft-lines], the anchor a sign-off checks since [#327], as the owner chose on [#328]: the comment is trusted, by its whole edit history, which as of [#332] allows anyone's tick of its checkbox, its line names the record's blob at the head, and the comment showed that line before the command was posted, the same second counting as after.
  - It refuses the whole run when the comment lists the drafts as of an older commit than the pull request's head, saying to try again once the OKF check on the latest commit has run, so no one leaves text they couldn't have read, and no edit lands on a list a newer run is about to replace.
  - It refuses a record whose line says `blocked`, which the comments run writes under `okf.drafts: block`, since it can't merge as a draft, saying "verify it instead", as of 2026-12-12 and [#257], in place of "sign it off instead".
  - It refuses a record the head no longer holds as gone, not as changed, and one the comment has no ready line for, as one that "isn't marked "not verified" in the sign-off comment", as of 2026-12-12, in place of "isn't listed as ready to sign off".
  - It refuses the whole run for a login a line can't hold, so writing it never makes the line unreadable and drops the record from the count.
  - A record whose line already says `left` at its current text counts as left, with no edit, so asking twice does no harm, the reaction is still a thumbs up, and the run still posts the status.
- **It writes `left <login> <comment ID>` on each record's line, in one edit**[^leave-draft][^sign-off-comment-text], with the writers a CI run uses: each record's row becomes "left as a draft by `<login>`", linking the command's comment, then "To verify it anyway:" and `/okf verify <path>`[^sign-off-comment-rows], and the heading's count and the line under it, which names who must verify, drop to match[^sign-off-comment-steps]; until 2026-12-12 and [#257], the row said "To sign it off anyway:", and the summary's waiting count dropped instead.
  - It finds each waiting row by its start alone, the same whatever the reason, so it can mark the row without the facts the reason was worded from[^sign-off-comment-rows]: as of [#364], the record's title linked into the diff, then its path, then "not verified: ", or, for a record with no title, or a row an older okf-check wrote, its linked path then "not verified: ".
    - The hidden line holds the path and blob, not the title, so the run keeps the row's start as it was, title included, and rewrites only what follows it.
    - The title must read as the comment escapes one, with no bracket or backtick that isn't escaped, so another record's title or verifier can't hold this row's link and path and pass for it.
  - As of [#332], it keeps the comment's checkbox as someone left it, checked or not, and drops it once every ready line is left, putting "To verify, post a comment:" in place of the box and "Or post a comment:", as the next CI run would write it; until 2026-12-12 the box had a note about the GitHub mobile app, dropped with it.
  - It refuses when the comment isn't as a CI run wrote it, such as one an older okf-check wrote with a summary line in place of the heading and the line under it, as of 2026-12-12, saying to ask again once the OKF check has run again[^sign-off-comment-text], or when its edit would grow the comment past the 65,536 characters GitHub takes even with the folded blocks dropped, which it drops first, as of [#329], saying to leave fewer records at once.
  - It then reads the comment back and posts the `⏳ OKF drafts` status: `success` only while the comment is still at the head with nothing left waiting, and the count otherwise. After a `success`, it reads the comment once more, and posts the count again when a CI run rewrote it meanwhile, so a stale `success` never stands.
  - A status GitHub refuses fails the run: it reacts with a thumbs down and says on the pull request that the merge may still wait on it.
  - **Rejected:** leaving the edit to the next CI run, as [#303] first chose, since a merge blocked by the status would then wait on a push no one needs to make.
- **There are no review threads to leave by, as of [#329]**: until then, a reply `/okf leave-draft` in a draft's thread left its record by its threads, replying in each with who asked, then resolving it; [#329] removed it with the threads, so the sign-off comment's line is the one record of who left a draft (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).
- **It commits nothing**, so it never needs the head to stay where it read it; a push meanwhile gets its own OKF check, and a push that changes a left record's text asks for it again, since its line's `left` holds only at the blob it names.
- **Its comment and reaction follow a sign-off's**[^leave-draft]: a comment on the pull request lists what was left and what wasn't, with why, only when something wasn't; a request with no records, or both records and `all`, or `all` with no ready line, is refused in one comment; the run reacts with a thumbs up when every record asked for was left and the status posted, a thumbs down otherwise; and it exits `0` when it left any record and posted the status.
- **`/okf verify all` passes over a record left on its line, while naming it signs it**, unless it was left at or after the second the person asked, so no one overrides a choice they couldn't have seen (see [How a record is signed off from GitHub](sign-off-from-github.md)).
- **The sign-off comment offers `/okf leave-draft all`**, as of 2026-12-12 under "To merge it as a draft on purpose," with why on the next lines, and a bullet after it saying to name drafts in place of `all` for some, only with someone in `okf.signers` and never under `okf.drafts: block`[^sign-off-comment-steps].

## Why

- One comment on a phone settles every draft either way, so a pull request never waits on someone tapping through each record.
- Running every sign-off check means `/okf leave-draft` adds no way to let a record through that `/okf verify` wouldn't, and the record's row names who decided, as a hand-written reply in a thread never did.

## Consequences

- This repo's caller, `sign-off.yml`, runs the latest okf-tools from npm, so the command works here only once a release ships it.
- A record left this way still merges as a draft, and a check run with `--strict` still fails until it's signed off.
- A review thread an older okf-check left open on a pull request across the upgrade stays open, and a draft left by resolving it waits again, so it needs `/okf leave-draft` posted once more.

## Links

- [#303] — the issue, where the owner chose signers only, the app's token in the same job, the reply naming the person, and the sign-off comment's commit.
- [#332] — the checkbox, whose tick the sign-off comment's trust allows, and which `/okf leave-draft` keeps or drops.
- [#328] — the `⏳ OKF drafts` status, where the owner chose to have a comment's run write `left` on the sign-off comment's line with the job's `GITHUB_TOKEN`, edited at once.
- [#257] — the end-to-end sign-off on a scratch pull request, whose run on 2026-12-12 reworded the sign-off comment with one verb, "verify", which changed the rows and the heading a leave-draft run rewrites, and its refusals.
- [#364] — the title at the start of each row, which this finds a row by and keeps.
- [#329] — retiring the review threads and the reply in one, so the sign-off comment's line is the only way to leave a draft, settled on 2026-12-11.
- [#302] — the sign-off comment, which filed this.
- [#327] — moving what a sign-off checks to the sign-off comment.
- [#295] — a reply in a thread that asked, which reused this plan until [#329] removed it (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
- [#226] — the `/okf verify` comment this reads like.
- [#210] — the tracker for signing off from GitHub.

[^leave-draft]: `src/leave-draft.ts`, the run that edits the comment and posts the status.

[^leave-draft-lines]: `src/leave-draft-lines.ts`, which records a run leaves, and its comment's words.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, the reusable workflow.

[^sign-off-comment-text]: `src/sign-off-comment-text.ts`, the comment's text and its rewrite.

[^sign-off-comment-rows]: `src/sign-off-comment-rows.ts`, the comment's rows.

[^sign-off-comment-steps]: `src/sign-off-comment-steps.ts`, the comment's heading, the line under it and its steps.

[^sign-off-command]: `src/sign-off-command.ts`, the `okf sign-off` command.

[^sign-off-request]: `src/sign-off-request.ts`, what a comment asks.

[#210]: https://github.com/jjloneman/okf-tools/issues/210
[#226]: https://github.com/jjloneman/okf-tools/issues/226
[#257]: https://github.com/jjloneman/okf-tools/issues/257
[#295]: https://github.com/jjloneman/okf-tools/issues/295
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#327]: https://github.com/jjloneman/okf-tools/issues/327
[#328]: https://github.com/jjloneman/okf-tools/issues/328
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#332]: https://github.com/jjloneman/okf-tools/issues/332
[#364]: https://github.com/jjloneman/okf-tools/issues/364
