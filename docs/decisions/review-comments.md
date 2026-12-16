---
type: Decision
title: "How okf-check.yml shows drafts on a pull request"
description: "Every draft record's `T001` is an annotation from the check job; with `review-comments: true`, on a same-repo pull request, `okf check --review-file`, which writes each `T001` and each `T007` for a committed change, and `okf review-comments` over `@octokit/core` also keep one sign-off comment on the conversation, with why each draft verified before needs verifying again folded under its row, and post the `⏳ OKF drafts` status, the comments job declaring `contents: read`, `pull-requests: write` and `statuses: write`, which every caller grants; the review thread it posted for each draft until 0.5.0, which the owner resolved to acknowledge it, is gone, replaced by `/okf leave-draft` and the status."
tags:
  - ci
  - comments
  - dependencies
  - github-actions
  - okf-check
  - okf-review-comments
  - permissions
  - pull-requests
  - rulesets
  - verification
sources:
  - id: ci-yml
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, which calls it on this repo's records
  - id: draft-facts
    resource: ../../src/draft-facts.ts
    title: src/draft-facts.ts, the facts T001 gives about a draft
  - id: draft-wording
    resource: ../../src/draft-wording.ts
    title: src/draft-wording.ts, why a draft needs verifying again, in words
  - id: github-client
    resource: ../../src/github-client.ts
    title: src/github-client.ts, the GitHub calls
  - id: okf-check-yml
    resource: ../../.github/workflows/okf-check.yml
    title: .github/workflows/okf-check.yml, the reusable workflow
  - id: review-comments
    resource: ../../src/review-comments.ts
    title: src/review-comments.ts, the okf review-comments command
  - id: review-head
    resource: ../../src/review-head.ts
    title: src/review-head.ts, whether the head holds each T007 commit
  - id: ruleset
    resource: ../../.github/rulesets/main.json
    title: .github/rulesets/main.json, which protects main
  - id: sign-off-comment-text
    resource: ../../src/sign-off-comment-text.ts
    title: src/sign-off-comment-text.ts, the comment's rows and folded blocks
  - id: source-facts
    resource: ../../src/source-facts.ts
    title: src/source-facts.ts, the facts T007 gives about a cited file's change
  - id: trust-rules
    resource: ../../src/trust-rules.ts
    title: src/trust-rules.ts, the T rules, which word T001
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T17:37:57Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:45:57Z" }
---

# How okf-check.yml shows drafts on a pull request

A draft record must not merge unnoticed, so the reviewer has to see each one on the pull request, see why it's a draft, and say whether it merges as one. [#146] first did that with a review thread for each draft, which the owner resolved to acknowledge it. Then [#302] added one sign-off comment that lists every draft, and [#328] a status that blocks the merge while one waits. The owner found the threads cluttered the conversation, on PR [#325], and [#326] planned their removal, which [#329] carried out on 2026-12-11.

## Decision

As of 2026-12-11, from `.github/workflows/okf-check.yml`[^okf-check-yml], `src/review-comments.ts`[^review-comments] and `src/sign-off-comment-text.ts`[^sign-off-comment-text]:

- **Every draft's `T001` is an annotation**, from the check job, with or without `review-comments`, and every finding still prints as a line, since GitHub shows only so many annotations and hides their paths in the log.
  - Annotations show only on the Files changed tab and the check's page, never on the conversation, and as plain text, so they can't link anything; so the sign-off comment is the full list.
- **An opt-in input, `review-comments`, off by default**, so a caller that doesn't set it sees annotations alone.
  - **Only on a `pull_request` from the same repo:** a fork's token can't write, so there, and on any other event, the drafts are annotations alone.
  - With it on, the check job runs `okf check --review-file`, which writes the drafts as JSON for the comments job, and a write that fails fails the check; as of [#378], it writes each draft's `T001` and each `T007` for a change in a commit, with the commit and the record's latest sign-off, which the comment lists as "verify again" for a record still signed off[^source-facts]; then the comments job, `💬 OKF sign-off comment`, runs `okf review-comments`[^okf-check-yml].
  - **Whether the head holds each `T007` commit comes from `okf check` itself**, as of [#378]: on a pull request's run, `--review-file` reads the head from the job's event, `pull_request.head.sha`, and marks each `T007` commit `isInHead` with `git merge-base --is-ancestor` in the check job's checkout[^review-head]. okf-check.yml fetches that checkout whole, and its second parent is the head, as a fetch of PR [#398]'s merge ref showed on 2026-12-13.
    - A commit git can't place is left unmarked, which the comment reads as held, so a record's row says to merge the base branch in only when git says the head lacks the change.
    - It takes no flag, so the workflow passes nothing an older okf would refuse, and only the review file carries the mark, so `--format json` is unchanged.
    - The owner chose it on 2026-12-13, after a probe on okf-tools' own commits, all read-only: the head was `4bd07bd`, which holds `d7e9eae`, 4 commits back, and `2b0a718`, 150 back, but not `main`'s newer `b49cc42`. Each way answered every commit right:

      | Way                                    | 4 back                   | 150 back                    | Newer `main`            |
      | -------------------------------------- | ------------------------ | --------------------------- | ----------------------- |
      | REST compare                           | 85 files, 467 KB, 558 ms | 300 files, 1.24 MB, 1151 ms | `behind`, 11 KB, 433 ms |
      | GraphQL path history, no date          | 0.9 KB, 329 ms           | 0.3 KB, 330 ms              | 0.4 KB, 1288 ms         |
      | GraphQL path history since its date    | 0.1 KB, 292 ms           | 0.2 KB, 339 ms              | 0.1 KB, 434 ms          |
      | `git merge-base --is-ancestor`, chosen | 29 ms                    | 31 ms                       | 32 ms                   |

    - **Rejected:** GitHub's compare API, which an earlier draft of [#378] called once per commit from `okf review-comments`: `per_page` limits only its commits, so it answered with every changed file and its patch, growing with the commit's distance, and any failure, such as a 404 for a commit GitHub no longer serves, failed the whole comment.
    - **Rejected:** GraphQL's history of a cited path from the head, small and quick, but with no date it pages through a path's whole history for a commit the head lacks, and with the commit's date it rests on how GitHub's `since` treats a rebased commit's dates and a renamed path, which the probe didn't check.
- **`okf review-comments` keeps one sign-off comment on the conversation and posts the `⏳ OKF drafts` status on the head**[^review-comments]: the comment lists each draft with where it stands and the commands to post, and the status fails while a draft waits, which a ruleset can require (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md) and [How the OKF drafts status blocks a merge while drafts wait](drafts-status.md)).
  - A run that can't reach the pull request says why and passes, since the annotations still show each draft; a read that fails posts the status as `error`, and a run whose head moved on posts nothing, since the newer push's run posts it[^review-comments].
- **Under each row of a draft signed off before, a folded `<details>` block, "Why it needs verifying again"**, gives what the thread used to: its facts, as bullets with a bold lead-in, in the order they happened[^draft-wording][^sign-off-comment-text]; as of 2026-12-12 and [#257], it and its first lead-in were renamed from "Why it needs a sign-off" and **Last sign-off**, so the comment uses one verb, "verify" (see [How okf-tools words what people read](writing.md)):
  - **Last verified**, with its time and who made it;
  - **Marked as changed**, with `generated.at` and `generated.by`, so the two times show the change came after the sign-off;
  - **Reason**, quoting the reason a re-stamp wrote, such as the merge driver's, when there is one;
  - **Text**, when there's a base copy to compare: changed since the base branch, or unchanged, naming the cited files the branch changed, or saying that only the frontmatter changed; as of [#490], it names each frontmatter key that changed too, as `T006` counts them, set as code, whether the text changed or not.
  - A draft never signed off has no facts, so no block: `T001` gives none for it, nor for one whose sign-off is current, ahead of the clock, or unreadable, which other rules report.
  - It's folded, so the list of rows stays short, and **past the comment's 60,000-character cut, every block is dropped first**, then rows, so a record never loses its row or its hidden line to make room for a block.
  - It was added in [#329], as the owner chose on 2026-12-11, since the annotations can carry neither the links nor the layout.
  - **Rejected:** the facts as a multi-line annotation, which never shows on the conversation, can't link, and counts against GitHub's cap; the annotation alone, which loses the facts on the conversation; and a follow-up issue, which would rebuild the wording [#329] would otherwise delete.
- **The facts keep the layout [#203] chose for the thread on 2026-11-29**, after five versions were rendered, so they read the same as before:
  - **Worded from the finding's `draft` facts, not its message**: `T001` carries each fact on its own[^trust-rules], and `okf check --review-file` writes them with the finding[^draft-facts], so a reworded message breaks nothing, which moved `CHECK_SCHEMA_VERSION` to 3 (see [How okf check numbers, ranks and reports its rules](check-rules.md)).
  - **A time is written in words, to the minute, in UTC**, such as "November 29, 2026, 00:36 UTC"; two in the same minute are both written to the second, a day alone is written as a day, and a time that can't be read is set as code.
  - **Each cited file the branch changed is named by its path from the repo root**, linked to its file on the Files changed tab, `<pull request>/files#diff-<SHA-256 of its path>`, as the owner asked on PR [#162]; a file the diff doesn't hold is set as code with no link[^sign-off-comment-text].
  - **A record's own text can't break the layout**[^draft-wording]: an actor or a path is set as code on one line, the fence longer than any backtick in it, with control characters and bidi marks taken out; the reason can't mention anyone or open an HTML comment, so it can't ping someone or forge a hidden line, and as of [#329] its brackets are escaped and its control and bidi characters taken out, so it can't show a checkbox, a link or an image in the comment a sign-off trusts; each later line of a reason is indented, as the owner chose on [#179]; and a line's leading `>` is escaped, so a record's own `> [!CAUTION]` can't open an alert.
- **The review thread for each draft is gone**, as of [#329], with the `sign-off-comment` and `thread-replies` inputs and `okf review-comments`' `--sign-off-comment` and `--thread-replies` flags; `--sign-off-checkbox` works alone.
  - From [#146] until 0.5.0, a draft was a file-level review comment, found again by a hidden marker naming the record, the code and its blob, which the owner resolved to acknowledge the draft, and which `main`'s rule that every thread be resolved held until then.
  - **Why they went, as the owner chose on [#326]:**
    - a thread for each draft cluttered the conversation, as PR [#325] showed, and said again what the sign-off comment already listed;
    - resolving a thread to acknowledge a draft is replaced by `/okf leave-draft`, which writes who left the record on its line in the sign-off comment (see [How a record is left as a draft from GitHub](leave-draft.md)), and by the `⏳ OKF drafts` status, which blocks the merge while a draft waits;
    - and a sign-off already checked the comment's lines, not the thread, as of [#327].
  - **Old threads aren't migrated**, as the owner chose on 2026-12-11: no other repo called `okf-check.yml`, as of 2026-12-11, so a thread an older okf-check left open stays as it is, for the owner to resolve by hand. **Rejected:** a release that resolves its own open threads and carries each resolved one over as `left`, which nothing would have used.
- **The comments job declares `contents: read`, `pull-requests: write` and `statuses: write`, under a workflow-wide `permissions: {}`**, as the owner chose on [#338] on 2026-12-12, so OpenSSF Scorecard's Token-Permissions check, which scored 0 while the job declared none, can score 10 (see [How okf-tools scans its own security](security-scanning.md)); it no longer needs `contents: write`, which only resolving a thread did[^okf-check-yml].
  - **Every caller grants all three, with `review-comments` or without:** a called job that asks for more than its caller grants fails the whole run before it starts, even when its `if` is false, as a probe showed on 2026-12-12 (`startup_failure` for a caller granting `contents: read` alone). A caller without comments grants writes no job of theirs uses, but a skipped job gets no token, so nothing holds them; no other repo called `okf-check.yml`, as of 2026-12-11, so the break cost no one.
  - **Rejected:** declaring no `permissions` on the job, so it took the calling job's, which it did until [#338]: it kept callers without comments at `contents: read`, but scored Token-Permissions 0 for the whole repo.
  - **Rejected:** moving the comments job to a reusable workflow of its own, which keeps callers without comments at `contents: read` and breaks only callers with comments, but makes each wire a second job with `needs`, `if: ${{ !cancelled() }}` and the same versions, where a missed `!cancelled()` loses the comment whenever the check fails; and running `okf review-comments` as a step of the caller's own job, which copies that logic into every caller.
  - **Rejected:** granting the three at the workflow's top level, which scores 9.5, since a top-level `statuses: write` costs 0.5, and hands the writes to every job that declares no `permissions` of its own.
  - The comments job runs the pull request's own okf, as the check job does, and installs with `--ignore-scripts`, so no dependency's install script runs with the token; a same-repo author can already push to the repo, and a fork never gets here.
  - The check job still declares `contents: read` alone.
- **One comments run at a time for each pull request**, by a `concurrency` group, so two runs never both find no sign-off comment and post it twice.
- **The check job keeps its name, `🩺 OKF check`**, so no caller's required check moves; the comments job, renamed `💬 OKF sign-off comment` in [#329], posts the status a ruleset requires, so it needn't be required itself.
- **The comment and the status are written by `okf review-comments`**, okf-tools' own command, tested like the rest of the package, as the owner asked in review on PR [#147]: the workflow runs in the caller's checkout, so it can't load a script from this repo, and code in a workflow's YAML isn't linted, typechecked or tested.
  - It calls GitHub through `@octokit/core`[^github-client], GitHub's own client, with the job's token. As of 2026-11-27, installing it adds about 6.3 MB to every repo that installs okf-tools, 5.1 MB of it types that never load, which the owner judged worth it on PR [#147].
  - **Rejected:** a hand-written client over `fetch`, which made the file long, and the `gh` CLI, whose answers are untyped and whose tests would fake a binary.
- **This repo opts in**[^ci-yml], with the checkbox, and its ruleset[^ruleset] lists `⏳ OKF drafts` as a required check from GitHub Actions, applied once 0.5.0 is on npm, so a draft merges only once it's signed off or left as a draft.

## Why

- The sign-off comment already lists every draft and how to sign it off, and a sign-off already checks its lines, so a thread for each draft only repeated it.
- A required status blocks a merge from where the owner already looks, the pull request's checks, and `/okf leave-draft` records who left a draft, where resolving a thread recorded nothing a run could read back.
- The folded block keeps on the conversation what the thread told a reviewer, why a record needs a sign-off, without making the list long.

## Consequences

- A caller of `okf-check.yml` drops `sign-off-comment` and `thread-replies`, and a caller of `okf-sign-off.yml` drops `thread-replies`, its relay workflow and its `workflow_run` trigger, since passing an input a reusable workflow no longer has fails the whole run before any job starts, as a probe showed on 2026-12-11.
- The calling job grants `contents: read` in place of `contents: write`.
- A caller moves the SHA it pins both workflows by and their `okf-version` together: the new workflow with an older okf posts threads and no status, and an older workflow with 0.5.0 fails on `--sign-off-comment`.
- This repo's own pull requests run the workflow first, as `ci.yml`'s `okf` job calls it from the same commit.

## Links

- [#146] — review comments the owner can resolve, the choice [#329] reversed.
- [PR #147][#147] — where the owner asked for the logic to leave the workflow's YAML, and judged `@octokit/core` worth its size.
- [PR #162][#162] — where the owner asked for the sources to link to their diffs.
- [#179] — a line break in a reason kept inside its bullet.
- [#203] — the five layouts tried, and the one the folded block keeps.
- [#257] — the end-to-end sign-off on a scratch pull request, whose run on 2026-12-12 renamed the folded block and its **Last verified** lead-in.
- [#302] — the sign-off comment.
- [#325] — the pull request where the threads cluttered the conversation.
- [#326] — the plan to remove the review thread for each draft, and the owner's picks.
- [#327] — moving what a sign-off checks from the thread to the sign-off comment's lines.
- [#328] — the `⏳ OKF drafts` status, and `/okf leave-draft` writing `left` on the comment's line.
- [#329] — removing the threads and thread replies, adding the folded block, and dropping `contents: write`, settled on 2026-12-11.
- [#338] — the comments job declaring its own permissions, for Scorecard's Token-Permissions, and the options weighed, settled on 2026-12-12.
- [#378] — `--review-file` writing each `T007` with a commit, for the comment's "verify again" rows, and whether the head holds it, after the probe of three ways on 2026-12-13.
- [PR #398][#398] — the pull request whose merge ref showed the check job's checkout holds the head as its second parent.
- [#490] — naming the frontmatter keys that changed in the folded block's **Text** line.
- [How okf check numbers, ranks and reports its rules](check-rules.md) — the JSON report's `schemaVersion`.
- [How okf-tools scans its own security](security-scanning.md) — Scorecard, whose Token-Permissions check this scores.
- [How okf check judges whether a sign-off still holds](trust-rules.md) — what `T001` says.
- [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md) — the replies removed with the threads, deprecated.

[^okf-check-yml]: `.github/workflows/okf-check.yml`, the reusable workflow.

[^review-comments]: `src/review-comments.ts`, the `okf review-comments` command.

[^sign-off-comment-text]: `src/sign-off-comment-text.ts`, the comment's rows and folded blocks.

[^draft-wording]: `src/draft-wording.ts`, why a draft needs verifying again, in words.

[^trust-rules]: `src/trust-rules.ts`, the `T` rules, which word `T001`.

[^draft-facts]: `src/draft-facts.ts`, the facts `T001` gives about a draft.

[^source-facts]: `src/source-facts.ts`, the facts `T007` gives about a cited file's change.

[^github-client]: `src/github-client.ts`, the GitHub calls.

[^review-head]: `src/review-head.ts`, whether the head holds each `T007` commit.

[^ci-yml]: `.github/workflows/ci.yml`, which calls it on this repo's records.

[^ruleset]: `.github/rulesets/main.json`, which protects `main`.

[#146]: https://github.com/jjloneman/okf-tools/issues/146
[#147]: https://github.com/jjloneman/okf-tools/pull/147
[#162]: https://github.com/jjloneman/okf-tools/pull/162
[#179]: https://github.com/jjloneman/okf-tools/issues/179
[#203]: https://github.com/jjloneman/okf-tools/issues/203
[#257]: https://github.com/jjloneman/okf-tools/issues/257
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#325]: https://github.com/jjloneman/okf-tools/pull/325
[#326]: https://github.com/jjloneman/okf-tools/issues/326
[#327]: https://github.com/jjloneman/okf-tools/issues/327
[#328]: https://github.com/jjloneman/okf-tools/issues/328
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#338]: https://github.com/jjloneman/okf-tools/issues/338
[#378]: https://github.com/jjloneman/okf-tools/issues/378
[#398]: https://github.com/jjloneman/okf-tools/pull/398
[#490]: https://github.com/jjloneman/okf-tools/issues/490
