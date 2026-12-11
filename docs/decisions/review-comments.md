---
type: Decision
title: How okf-check.yml posts drafts as review comments
description: "With `review-comments: true`, the reusable workflow posts each draft record's `T001` on a same-repo pull request as a file-level review comment, through `okf check --review-file` and `okf review-comments` over `@octokit/core`; a hidden marker naming the record, the code and its blob finds each comment again, the owner resolves it to acknowledge the draft, the comments job takes the calling job's `contents: write` and `pull-requests: write`, and anything it can't post falls back to annotations."
tags:
  - ci
  - dependencies
  - github-actions
  - okf-check
  - okf-review-comments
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
  - id: github-client
    resource: ../../src/github-client.ts
    title: src/github-client.ts, the GitHub calls
  - id: okf-check-yml
    resource: ../../.github/workflows/okf-check.yml
    title: .github/workflows/okf-check.yml, the reusable workflow
  - id: review-comments
    resource: ../../src/review-comments.ts
    title: src/review-comments.ts, the okf review-comments command
  - id: review-plan
    resource: ../../src/review-plan.ts
    title: src/review-plan.ts, what a run posts, edits, or resolves
  - id: review-wording
    resource: ../../src/review-wording.ts
    title: src/review-wording.ts, each review comment's text
  - id: ruleset
    resource: ../../.github/rulesets/main.json
    title: .github/rulesets/main.json, which protects main
  - id: trust-rules
    resource: ../../src/trust-rules.ts
    title: src/trust-rules.ts, the T rules, which word T001
status: draft
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T01:50:05Z }
verified: { by: human:jjloneman, at: 2026-12-11T00:21:42Z }
x-okf-restamp-reason: src/review-comments.ts, src/github-client.ts, okf-check.yml and ci.yml changed
---

# How okf-check.yml posts drafts as review comments

A notice on a pull request can't be replied to, resolved or deferred, so the owner had no way to say that a draft would merge unverified, or why. #146 asked for a draft's finding to be a review comment instead, which the owner resolves to acknowledge it.

## Decision

As of 2026-11-27, from `.github/workflows/okf-check.yml`[^okf-check-yml]:

- **An opt-in input, `review-comments`, off by default**, so a caller that doesn't set it sees no change.
- **Only on a `pull_request` from the same repo:** a fork's token can't write, so there, on any other event, and for a comment GitHub refuses, each draft stays an annotation.
  - So does a draft the pull request doesn't change, such as a record in scope under `--changed` for citing a changed file, since GitHub takes a comment only on a file in the diff.
  - When the threads can't be read, such as when the calling job grants no `pull-requests` access, every draft is an annotation.
- **Only `T001` becomes a comment**, the one finding that's about whether a record may merge as it is.
  - Every other finding stays an annotation, and an error such as `T006` or `T008` still fails the check job, so resolving a thread can't wave it through.
  - With `review-comments` on, the check job runs `okf check --review-file`[^okf-check-yml], which writes the drafts as JSON and leaves them out of the annotations, and prints every finding as a line as before.
- **A file-level comment, not a line comment**, so it never needs a line inside the diff, and never moves with one.
- **A hidden marker, `<!-- okf-check: <path> <code> <blob> -->`, finds a comment again**, with the record's git blob at the pull request's head, so a run tells a changed record from an acknowledged one by its text, not its line, and a change to the record on the base branch, which the merge checkout holds, asks for no new acknowledgment:
  - a thread for the same blob is kept as it is, resolved or not, its text edited only when the wording changed;
  - an open thread for an older blob is edited to the new one;
  - when every thread for the record is resolved, a changed record gets a new comment, so a resolved thread stays resolved until the record changes again;
  - every other open thread, as when the record was signed off, is resolved, with its marker's blob set to `0`, so if the record comes back as it was, a resolution the owner never made can't stand for theirs;
  - only a marker on a comment by `github-actions` counts, so no one else's comment can stand in for one.
- **A hidden line right before the marker, `<!-- okf-commit: <sha> -->`, names the commit the comment was written for**, as [#317] settled on 2026-12-10, so a sign-off could refuse a record whose cited files changed since (see [How a record is signed off from GitHub](sign-off-from-github.md))[^review-plan]. As of [#327], a sign-off reads that commit from the sign-off comment's line for the record instead, so this line is no longer read, and [#326] removes the threads with it:
  - a new comment, or an edit for a new blob, names the head the run checked;
  - an edit at the same blob for new wording alone, such as `okf.signers` turning readable or a new release's wording, keeps the commit it named, so a wording edit can't carry it past a cited file's change the comment never showed;
  - a comment an older okf-check wrote names none, so a run adds the line once, naming the head, even where it keeps the comment's text because `okf.signers` can't be read; a resolved thread's marker, whose blob is `0`, names none;
  - it's a line of its own, not a fourth field of the marker, since an older okf's marker pattern is anchored at the comment's end and still reads the marker after it, so a newer okf-check and an older `okf sign-off` still work together.
  - **Rejected:** the commit as the marker's fourth field, which an older okf can't read: an older okf-check would post a second thread for each draft.
- **A comment is laid out to be scanned, and worded for a person**, as the owner asked in review on PR #147 and again on PR #201, where a draft's comment read as hard to follow. #203 tried five versions and chose this one on 2026-11-29[^review-wording]:
  - **A GitHub alert holds only the heading and why the record is a draft**, picked by the finding's severity, so the alert alone shows it: `NOTE` for a draft at `info`, `WARNING` for a warning, and `CAUTION` for an error.
    - This reverses the choice made on PR #147, `IMPORTANT` for a draft at `info`, since its thread blocks the merge. The owner found `IMPORTANT` unclear beside info, warning and error, and `NOTE` reads as information, not a failure.
    - **Rejected:** `WARNING` for a draft at `info` and `CAUTION` for both others, which leaves a `warn` draft and a `block` draft looking the same; and an emoji in the heading, which the alert's own icon makes redundant.
  - **The heading says what the comment is for in plain words**, "Draft record: needs a new sign-off", or "needs a sign-off" for a draft with no outdated sign-off to name, then the code, linked to the README's table of its rules.
    - The severity is left out, since the alert shows it.
    - The link is to the README on `main`, not the installed version's tag, since a release's README can predate a rule, and a code is never reused.
    - **Rejected:** "`T001` draft" as the heading, which says nothing to a reader who doesn't know the code.
  - **The summary runs in the order things happened**: the record was marked as changed after its last sign-off; that sign-off no longer covers the record, with a link to §5.3; so its status is back to draft.
    - It never says "it": the record and the sign-off are named each time, since "it was re-stamped after it" left the reader to work out which was which.
    - It says "marked as changed", not "re-stamped", which is okf-tools' own word.
    - A draft whose finding carries no facts is said only to be a draft, "so the record doesn't count as signed off", since `T001` gives none for a draft never signed off, and none for one whose sign-off is current, ahead of the clock, or unreadable, which other rules report.
    - **Rejected:** "edited after its last sign-off" for a record whose text differs from the base branch's, since a sign-off on the branch may have covered the edit before a later re-stamp; and the conclusion first, "this record is a draft, so … no longer counts: …", which the owner read as a chain running backwards.
  - **The facts follow the alert as bullets, each with a bold lead-in**, in the order they happened:
    - **Last sign-off**, with its time and who made it;
    - **Marked as changed**, with `generated.at` and `generated.by`, so the two times show the change came after the sign-off;
    - **Recorded reason**, quoting what `okf touch --reason` wrote, when there is one;
    - **Record text**, when there's a base copy to compare: changed since the base branch, or unchanged, naming the cited files the branch changed, or saying that only the frontmatter changed.
    - A draft whose finding carries no facts has no bullets.
    - **Rejected:** a bullet for every clause of the message, as before, where one bullet named the changed file and the next quoted a reason naming it again; one merged bullet holding the reason, the text and the file; and a "Text:" lead-in, which is no part of why the record is a draft.
  - **A time is written in words, to the minute, in UTC**, such as "November 29, 2026, 00:36 UTC", as a person reads one; the record itself holds the time to the second.
    - Two times in the same minute are both written to the second, since they'd otherwise read as one and hide which came first.
    - A day alone, such as `2026-10-02`, is written as a day, with no time of day it never had.
    - A time that can't be read is set as code, as written.
  - **The comment is worded from the finding's `draft` facts, not its message**: `T001` carries each fact on its own[^trust-rules], and `okf check --review-file` writes them with the finding[^draft-facts].
    - This reverses the rejection of a field for the reason, made when the comment could find the reason in the message. A labeled layout needs every fact on its own, and finding five phrases in a message would break each time the message is reworded.
    - So `CHECK_SCHEMA_VERSION` moves to 3, a breaking change to the JSON report (see [How okf check numbers, ranks and reports its rules](check-rules.md)).
    - The comment no longer splits the message at `; `, so the reason's lead that #171 and #178 shared between `T001` and the comment is gone, and a reason holding a `; ` needs no special case.
    - A finding with no `draft` facts is worded as a draft and no more, whatever its code; only `T001` reaches the comments.
  - **A record's own text can't break the layout**[^review-wording]:
    - an actor, such as the signer's `by`, and a cited file's path are set as code on one line, the fence longer than any backtick in it, with control characters and bidi marks taken out, as `toTerminalLine` does for the terminal;
    - the reason can't mention anyone or open an HTML comment, so it can't ping someone or forge a marker;
    - each later line of a reason is indented two spaces, so a line break or a blank line keeps the rest in the same bullet, as the owner chose on #179 for a hand-written `x-okf-restamp-reason`, which `okf touch --reason` would refuse;
    - a line's leading `>`, after at most three spaces, is escaped as `\>`, so a record's own `> [!CAUTION]` can't open a quote or an alert; after four, Markdown reads the line as code, where a `\` would show;
    - a reason's white space at either end is dropped, so a block scalar's last line break doesn't put the closing quote on a line of its own;
    - a line ending is any of LF, CRLF or a lone CR, as Markdown reads them, and the reason otherwise reads as the record wrote it, so its inline markup renders.
  - **Each cited file the branch changed is named by its path from the repo root**, such as `src/check.ts`, not as the record wrote it, `../../src/check.ts`, which the owner found made the reader work backwards.
    - It links to its file on the Files changed tab, as the owner asked on PR #162[^review-plan][^review-wording]: `<pull request>/files#diff-<SHA-256 of its path>`, the anchor GitHub gives each file of a pull request's diff, as tried on PR #162 on 2026-11-27.
    - A file the pull request doesn't change is set as code with no link, since its anchor isn't on the page; so is one the pull request renamed, still cited by its old path.
    - The pull request's page is built from `GITHUB_SERVER_URL`, a trailing slash dropped, so a GitHub Enterprise host links to itself.
    - **Rejected:** linking in the annotations too, which print as plain text.
  - **What to do next, pick one**, each step opening with its goal:
    - **To sign off again**, check the record against the cited files the branch changed, then run `okf verify` and push; the next CI run resolves the thread.
      - Under `sign-off-comment: true`, with someone in `okf.signers`, the step also gives the record's `/okf verify <path>` line to post on the conversation (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)).
    - **To leave the record as a draft**, reply with `📝 Leaving this record as a draft on purpose.`, set in a code block to copy, adding why if it helps, then resolve the thread, which stays resolved until the record changes again.
      - **Rejected:** `🚫 Intentionally leaving this record unverified.`, the owner's first wording on #203, and the same with "unsigned": 🚫 reads as blocked, the opposite of letting a record through; a re-stamped record still holds its old sign-off, so "unsigned" isn't quite true; and "draft" is the word the heading, the summary and the record's own `status` use.
      - The line is short, since the GitHub mobile app cuts a long line in a code block off at the screen's edge, as the owner saw on PR #206 on 2026-11-29.
      - Under `sign-off-comment: true`, with someone in `okf.signers`, as of 2026-12-10, the step gives the record's `/okf leave-draft <path>` line first, to post on the conversation, which replies with the note and resolves the thread for the person, and keeps the reply by hand beside it (see [How a record is left as a draft from GitHub](leave-draft.md)).
      - With `thread-replies: true` too, both steps say first to reply with the command in the thread itself (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
    - **The reply is for people only.** A run reads only a thread's first comment, its own, and goes by the marker and whether the thread is resolved, so the reply leaves a note of the choice and changes nothing. The thread query also reads the last comment's text, as of 2026-12-10, only so `/okf leave-draft` doesn't post its note twice. Reading it back would change when a thread counts as settled, which #203 left out of scope. `okf sign-off` reads a thread's replies only for a `/okf verify` or `/okf leave-draft` reply, as of 2026-12-10, never this note.
    - **A draft at `error`, as `okf.drafts: block` makes one, gets the sign-off step alone**, with a line saying the repo blocks drafts, since its check fails whatever happens to the thread, so replying and resolving wouldn't let it merge.
    - **A draft at `warning` adds that a check run with `--strict` still fails** until the record is signed off, since the comment can't tell whether the run was strict.
    - One word for each idea: "sign off" and "draft" throughout, with `okf verify` named once as the command that does it, and "CI run", not "check", for the run, since "check" is what the reader does to the record.
  - **A thread `okf check` resolves gets a plain quote on top** saying why and at which commit, linked to that commit on the pull request, then the finding as it was, folded into `<details>` as the original report, as the owner asked on #203:
    - ✅ **Resolved** when its draft is gone, as when the record was signed off;
    - ↪️ **Superseded** when the draft is still reported, as a newer thread for the record's new text replaces it.
    - **The report is history**: its summary line reads "Original report: draft record needed a new sign-off", with the code, its sentences are in the past tense, and its steps are left out, since nothing is left to do.
    - It says "no longer reported as a draft" and not how it was settled, since the run sees only that the finding is gone.
    - A thread in a layout before #203 keeps its text as it was, without its steps, under a summary that names only its code, since such a thread may be resolved before a run rewords it.
    - It drops only the comment's first line as the alert's marker, so a line of the record's own text that reads as one stays.
    - **Rejected:** a `TIP` alert, tried first on #203, and the `NOTE` it had before, which a live draft at `info` now uses: no alert's label fits, since a resolved thread is neither a tip nor a note to act on.
    - **Rejected:** the report left open under the quote with its sign-off step struck out, as before #203. It still said "needs a new sign-off" in the present tense under "Resolved", the step struck out was the one that was done while the other still read as an instruction, and many screen readers don't announce a strikethrough.
  - **Every version was rendered before it was chosen**, with `gh api markdown` in `gfm` mode on 2026-11-29, as the layout before it was on 2026-11-28.
    - GitHub renders an alert only at the top level of a comment: not in a list item, and not inside `<details>`, as tried on 2026-11-29; Markdown inside `<details>` renders when a blank line follows the summary, as tried the same day.
    - An unquoted blank line, or a line that opens a block, ends an alert, which is why every line of the alert is quoted and the facts sit after it.
  - **The wording follows published guidance**, read on 2026-11-29: the Nielsen Norman Group's on error messages (plain language, the exact problem, a way forward, codes kept for diagnosis) and on scanning (keywords set apart, lists, half the words); Google's developer style guide (reuse the noun where "it" is unclear, state a step's goal before its action, write dates in words); Digital.gov's plain language guide (one idea in each sentence); and GitHub's Primer (info for context, warning for a possible problem).
  - **Rejected versions**, each rendered on #203:
    - **A:** `NOTE`, a one-sentence summary opening with the conclusion, and one bullet merging the reason, the unchanged text and the file. The owner kept its `NOTE`, and found its sentence backwards and its two "it"s unclear.
    - **B:** `WARNING` for every draft, "This record changed its status to draft", and one line of bold-labeled facts. The owner liked that it says why the comment exists; it loses the severity.
    - **C:** `NOTE`, with labeled bullets for the text, the changed file and the reason. The owner kept its lead-ins, without "Text:".
    - **D:** `NOTE`, with the reason inside one summary sentence and no bullets. The owner liked its order; it never says when the change happened, and the summary grows with the record's own text.
  - Since a run edits a comment whose wording changed, a new layout reaches every open and resolved thread on the next run, and a resolved one stays resolved.
- **The comments job declares no `permissions`, so it takes the calling job's**, which must grant `contents: write` and `pull-requests: write`, and the workflow drops its workflow-wide `permissions: {}`.
  - `pull-requests: write` posts and edits comments; resolving a thread also needs `contents: write`, as GitHub refused it with "Resource not accessible by integration" without it on PR #147, as of 2026-11-27.
  - The comments job runs the pull request's own okf, as the check job does, so the write access reaches the pull request's code. A same-repo author can already push to the repo, and a fork never gets here; the job installs with `--ignore-scripts`, so no dependency's install script runs with the token.
  - **Rejected:** asking for these in the workflow. A called job that asks for more than its caller grants fails the whole run before it starts, even when its `if` is false, so every caller that doesn't grant it would break.
  - The check job still declares `contents: read` alone.
  - **Rejected:** a second reusable workflow. The issue asked for an input, and a second call would run `okf check` twice.
- **One comments run at a time for each pull request**, by a `concurrency` group, so two runs never both post the same draft.
- **The check job keeps its name, `🩺 OKF check`**, so no caller's required check moves; the comments job is a new one, `💬 OKF review comments`, which falls back to annotations rather than failing, so it needn't be required.
- **Comments are posted by `okf review-comments`**, okf-tools' own command, tested like the rest of the package[^review-comments], as the owner asked in review on PR #147.
  - The workflow runs against the caller's checkout, so it can't load a script from this repo; the command reaches it as okf does, from the repo's own lockfile or `okf-version`, and the comments job installs it the same way the check job does.
  - It calls GitHub through `@octokit/core`[^github-client], GitHub's own client, with the job's token, and reads the record's blob at the head from the pull request's file list.
    - Octokit types each REST call by its endpoint, from GitHub's own API description, and handles the auth header and a GitHub Enterprise URL; GraphQL answers aren't typed, so the client narrows each field it reads.
    - The cost: as of 2026-11-27, installing it adds about 6.3 MB to every repo that installs okf-tools, 5.1 MB of it `@octokit/openapi-types`, which holds only types and never loads, for one command that runs only in CI. The owner judged that worth it in review on PR #147.
    - **Rejected:** a hand-written client over `fetch`, which the first move out of the workflow used, with no new dependency; the owner asked in review on PR #147 whether a GitHub package could replace it, since it made the file long.
    - **Rejected:** the `gh` CLI, which GitHub's runners have; okf would depend on it being installed, its tests would fake a binary, and its answers would be untyped all the same.
  - The command keeps its parts in separate files: the pure plan[^review-plan], its wording[^review-wording], the client, and the command that reads its inputs and runs them.
  - A run whose pull request's head has moved on since its push annotates its drafts instead, since its blob would be read from a commit its check never saw; the newer push's run posts them.
  - A marker whose path isn't valid percent-encoding is skipped, as no run of its own wrote it, and an answer without the pull request's threads falls back to annotations, rather than reading as none and posting every draft again.
  - **Rejected:** inline `actions/github-script` steps, which the first version used. The owner asked in review on PR #147 for them to be extracted: code in a workflow's YAML isn't linted, typechecked, or tested, so it sits outside the 100% coverage gate every other line of the repo meets, and a reviewer reads it without tests beside it.
  - That holds for every workflow in this repo, as AGENTS.md's CI section says: a `run` step holds only calls and the plumbing between them, and logic goes in a tested command or script.
  - **Rejected:** checking out okf-tools at the workflow's own commit to run a script file, which needs a SHA GitHub doesn't clearly expose to a called workflow, and leaves the script untested.
- **This repo opts in**[^ci-yml], to the sign-off comment too, with a ruleset[^ruleset] that already blocks a merge while a thread is unresolved, so a draft merges only once the owner has resolved its thread.

## Why

- Resolving a thread is GitHub's own way to say a point was seen and settled, and a ruleset can require it, so it needs no new button or app.
- Keying a comment by the record's blob ties the acknowledgment to the text that was acknowledged.

## Consequences

- A caller needs a version of okf-tools with `okf check --review-file` and `okf review-comments` before it turns `review-comments` on.
- This repo's own pull requests run the workflow first, as `ci.yml`'s `okf` job calls it from the same commit.
- A spec pin moves the spec link in `src/review-wording.ts` with every other spec link.

## Links

- [#146] — review comments the owner can resolve.
- [PR #147][#147] — where the owner asked for the layout, and for the logic to leave the workflow's YAML.
- [PR #162][#162] — where the owner asked for the sources to link to their diffs.
- [#171] — a re-stamp reason holding `; ` kept in one bullet, before #203 took the reason from its own field.
- [#178] — the reason's lead shared between `T001` and the comment, until #203.
- [#179] — a line break in a clause kept inside the alert.
- [PR #201][#201] — where the owner said a draft's comment was hard to read.
- [#203] — the five versions tried, and the layout chosen.
- [PR #206][#206] — where the reply line was reworded, and the mobile app's cut-off line seen.
- [#302] — the sign-off comment, and the `/okf verify` line in each thread.
- [#303] — `/okf leave-draft`, and its line in each thread.
- [#317] — the commit line before the marker, for a sign-off to check what a record cites.
- [#326] — removing the review thread for each draft.
- [#327] — moving the commit a sign-off checks to the sign-off comment.
- [How okf check numbers, ranks and reports its rules](check-rules.md) — the JSON report's `schemaVersion`.
- [How okf check judges whether a sign-off still holds](trust-rules.md) — what `T001` says.

[^okf-check-yml]: `.github/workflows/okf-check.yml`, the reusable workflow.

[^draft-facts]: `src/draft-facts.ts`, the facts `T001` gives about a draft.

[^review-comments]: `src/review-comments.ts`, the `okf review-comments` command.

[^review-plan]: `src/review-plan.ts`, what a run posts, edits, or resolves.

[^review-wording]: `src/review-wording.ts`, each review comment's text.

[^trust-rules]: `src/trust-rules.ts`, the `T` rules, which word `T001`.

[^github-client]: `src/github-client.ts`, the GitHub calls.

[^ci-yml]: `.github/workflows/ci.yml`, which calls it on this repo's records.

[^ruleset]: `.github/rulesets/main.json`, which protects `main`.

[#146]: https://github.com/jjloneman/okf-tools/issues/146
[#147]: https://github.com/jjloneman/okf-tools/pull/147
[#162]: https://github.com/jjloneman/okf-tools/pull/162
[#171]: https://github.com/jjloneman/okf-tools/issues/171
[#178]: https://github.com/jjloneman/okf-tools/issues/178
[#179]: https://github.com/jjloneman/okf-tools/issues/179
[#201]: https://github.com/jjloneman/okf-tools/pull/201
[#203]: https://github.com/jjloneman/okf-tools/issues/203
[#206]: https://github.com/jjloneman/okf-tools/pull/206
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#317]: https://github.com/jjloneman/okf-tools/issues/317
[#326]: https://github.com/jjloneman/okf-tools/issues/326
[#327]: https://github.com/jjloneman/okf-tools/issues/327
