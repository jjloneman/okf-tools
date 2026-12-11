---
type: Decision
title: How a record is left as a draft from GitHub
description: "A /okf leave-draft comment on a pull request, answered by okf-sign-off.yml's commands input and okf sign-off, leaves a pull request's drafts as drafts for a signer who asked: once the same checks a sign-off runs pass, it replies in each record's open draft review thread with the note, naming the person, and resolves the thread with the GitHub App's token, committing nothing; it refuses a record whose thread names older text, changed after they asked, or that okf.drafts: block blocks."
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
    title: src/leave-draft.ts, the run that replies and resolves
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
  - id: sign-off-request
    resource: ../../src/sign-off-request.ts
    title: src/sign-off-request.ts, what a comment asks
status: stable
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T00:18:43Z }
verified: { by: human:jjloneman, at: 2026-12-11T00:21:42Z }
---

# How a record is left as a draft from GitHub

A draft merges as one once someone resolves its review thread, and the thread asked them to reply with `📝 Leaving this record as a draft on purpose.` first (see [How okf-check.yml posts drafts as review comments](review-comments.md)). On a phone that is a copy, a paste and a tap in each record's thread, while `/okf verify all` signs every record off from one comment (see [How a record is signed off from GitHub](sign-off-from-github.md)). [#303], filed from [#302], asked for the same one comment to leave them as drafts.

## Decision

As of 2026-12-10, from `src/leave-draft.ts`[^leave-draft], `src/leave-draft-plan.ts`[^leave-draft-plan] and `src/sign-off-command.ts`[^sign-off-command]:

- **A new comment whose first line is `/okf leave-draft all`, or `/okf leave-draft` and records, leaves them as drafts**, read as `/okf verify` is: any case, then a space, a tab or the line's end, records split by commas, each path's wrapping backticks dropped, and the rest of the comment the person's, where they can say why[^sign-off-request].
  - `OKF_COMMANDS` lists both commands, and one reader tells them apart, so a reply in a thread, which [#295] added, parses both from one place (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
  - **Rejected:** a word after `/okf verify`, such as `/okf verify --draft`, which a person could mistake for a sign-off.
- **It's answered by `okf-sign-off.yml` with `commands: true`, in the same job, with the same GitHub App token**[^okf-sign-off-yml], as the owner chose on [#303]:
  - the job's `if` also starts for a comment that starts with `/okf leave-draft`; it's still a filter, not the guard, and a test reads the prefixes from the workflow and checks every command the parser reads starts the job;
  - a caller changes nothing, so it's a patch, not a breaking change; a caller's `okf-version` needs a release with the command, and until then an older `okf sign-off` reads the comment as no command and exits `0`;
  - resolving a thread needs contents write as well as pull requests write (see [How okf-check.yml posts drafts as review comments](review-comments.md)), which the app's token already holds, and its reply needs pull requests write.
  - **Rejected:** the workflow's `GITHUB_TOKEN`, which resolves threads too, as `github-actions[bot]` resolved every okf-check thread on PR [#304] (read on 2026-12-10); the job asks it for nothing, and granting it would hand a token to every caller's comment run.
  - **Rejected:** a new input or workflow, which every caller would have to copy, a breaking change for no gain.
- **Only a signer may ask, by every check a sign-off runs**[^sign-off-command], as the owner chose on [#303]: write access and a line in `okf.signers` on the default branch, a run from the default branch, a first attempt, a comment by its sender, an open pull request in this repo. Leaving a draft is the counterpart of signing it off, so it's the same people's call.
  - **Rejected:** anyone with write access, who can already resolve a thread by hand, since the reply names the person as the one who decided.
- **A record is left only by its review threads**[^leave-draft-plan], the test a sign-off signed by until [#327] moved it to the sign-off comment's lines: every open draft thread on it is the bot's, on the file its marker names, and names the record's blob at the head, and each was posted or last edited before the comment was, the same second counting as after.
  - It refuses a record with an open thread at older text, saying to try again once the OKF check on the latest commit has run, so no one leaves text they couldn't have read.
  - It refuses a record whose thread says the repo blocks drafts with `okf.drafts: block`, read from the thread's own alert[^review-wording], since it can't merge as a draft: sign it off instead. It reads that alert on a resolved thread too, so a thread someone resolved by hand isn't counted as left.
  - It refuses a record the head no longer holds as gone, not as changed.
  - It resolves every such thread on the record, not only one, since a run that kept the first and a sign-off that goes by the last would otherwise leave one open.
  - A record whose thread at its current text is already resolved counts as left, with no call to GitHub, so asking twice does no harm and the reaction is still a thumbs up. `all` counts such a record too, so posting `/okf leave-draft all` again before the next push isn't refused, and passes over a record whose only thread names older text.
- **It replies in each thread, then resolves it**[^leave-draft][^github-threads]:
  - the reply is `📝 Leaving this record as a draft on purpose, as <login> asked in this comment.`, the login set as code so no one is mentioned, linking the command's comment, or "on the conversation" when the event gives no link, as the owner chose on [#303]; then a line saying the list on the conversation shows it after the next CI run;
  - the reply leaves the note a person would have, so the thread reads the same either way; resolving it is still what counts;
  - a thread whose last comment already starts with the note this command posts for the same person, as after a run that replied but couldn't resolve, is only resolved, so asking again posts no second note; a note by hand, or for someone else, still gets the reply, so the thread always names who decided. The thread query reads each thread's last comment for this alone, with `comments(last: 1)`;
  - each record's threads are replied in and resolved one at a time, stopping at its first failure, which names the step and says to post the command again; one record's failure never stops the rest.
  - **Rejected:** resolving with no reply, which leaves no word of who chose it or why.
- **It commits nothing**, so it never needs the head to stay where it read it; a push meanwhile gets its own OKF check, whose new thread is open again.
- **Its comment and reaction follow a sign-off's**[^leave-draft]: a comment on the pull request lists what was left and what wasn't, with why, only when something wasn't; a request with no records, or both records and `all`, or `all` with no open draft thread, is refused in one comment; the run reacts with a thumbs up when every record asked for was left, a thumbs down otherwise; and it exits `0` when it left any record.
- **The sign-off comment isn't edited by the run**, as the owner chose on [#303]: its list is as of the commit its summary line links to, and the next CI run, on the next push, shows the record as left (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)).
  - **Rejected:** editing it from the run, which would need the drafts only `okf check` on a checkout finds, while the run never checks the pull request out.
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
- [#302] — the sign-off comment, which filed this.
- [#304] — the pull request whose okf-check threads `github-actions[bot]` resolved, read on 2026-12-10.
- [#327] — moving what a sign-off checks to the sign-off comment, while leaving a draft still goes by its threads.
- [#295] — a reply in a thread that asks, which reuses this plan.
- [#226] — the `/okf verify` comment this reads like.
- [#210] — the tracker for signing off from GitHub.

[^github-threads]: `src/github-threads.ts`, the thread reads, the reply and the resolve.

[^leave-draft]: `src/leave-draft.ts`, the run that replies and resolves.

[^leave-draft-plan]: `src/leave-draft-plan.ts`, which records a run leaves, and its words.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, the reusable workflow.

[^review-wording]: `src/review-wording.ts`, the note and each review comment's lines.

[^sign-off-command]: `src/sign-off-command.ts`, the `okf sign-off` command.

[^sign-off-request]: `src/sign-off-request.ts`, what a comment asks.

[#210]: https://github.com/jjloneman/okf-tools/issues/210
[#226]: https://github.com/jjloneman/okf-tools/issues/226
[#295]: https://github.com/jjloneman/okf-tools/issues/295
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#304]: https://github.com/jjloneman/okf-tools/pull/304
[#327]: https://github.com/jjloneman/okf-tools/issues/327
