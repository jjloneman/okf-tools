---
type: Decision
title: "How okf-check.yml keeps a sign-off comment on the pull request"
description: "With `review-comments: true`, `okf review-comments` keeps one comment on a same-repo pull request's conversation, posted by the workflow's `GITHUB_TOKEN`, that opens with how many drafts there are to verify and who must verify them, lists each draft record, and each signed-off record to verify again since a file it cites changed, with where it stands and why one isn't verified, folds under the row of one verified before why it needs verifying again, and gives `/okf verify all` and `/okf leave-draft all` to post when `okf.signers` on the default branch names anyone, as of the commit it names, with a hidden line for each record ready to sign off that a sign-off from GitHub checks, trusted only while no one but the bot ever edited the comment but to toggle its checkbox, and replaced once someone did; it records a /okf leave-draft on the record's line, posts the ⏳ OKF drafts status with it, and is the only list of drafts on the conversation, since the review thread for each draft went in 0.5.0."
tags:
  - comments
  - github-actions
  - okf-check
  - okf-review-comments
  - okf-sign-off
  - pull-requests
  - verification
sources:
  - id: cited-objects
    resource: ../../src/cited-objects.ts
    title: src/cited-objects.ts, the comparison of a record's cited files, shared with the sign-off
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which lists okf.signers
  - id: draft-wording
    resource: ../../src/draft-wording.ts
    title: src/draft-wording.ts, a record's own text and title set so nothing in it acts as markup
  - id: github-comments
    resource: ../../src/github-comments.ts
    title: src/github-comments.ts, the comments on the conversation
  - id: github-files
    resource: ../../src/github-files.ts
    title: src/github-files.ts, the changed files, which are added and which are removed
  - id: okf-check-yml
    resource: ../../.github/workflows/okf-check.yml
    title: .github/workflows/okf-check.yml, the reusable workflow
  - id: review-comments
    resource: ../../src/review-comments.ts
    title: src/review-comments.ts, the okf review-comments command
  - id: sign-off-checkbox
    resource: ../../src/sign-off-checkbox.ts
    title: src/sign-off-checkbox.ts, the checkbox and the edit that only toggles it
  - id: sign-off-comment
    resource: ../../src/sign-off-comment.ts
    title: src/sign-off-comment.ts, the comment's plan and text
  - id: sign-off-comment-rows
    resource: ../../src/sign-off-comment-rows.ts
    title: src/sign-off-comment-rows.ts, the comment's rows and why each draft isn't verified
  - id: sign-off-comment-run
    resource: ../../src/sign-off-comment-run.ts
    title: src/sign-off-comment-run.ts, which posts, edits or replaces the comment
  - id: sign-off-comment-steps
    resource: ../../src/sign-off-comment-steps.ts
    title: src/sign-off-comment-steps.ts, the comment's heading, the line under it and its steps
  - id: sign-off-comment-text
    resource: ../../src/sign-off-comment-text.ts
    title: src/sign-off-comment-text.ts, the comment's text, its folded blocks and lines, and the leave-draft rewrite
  - id: sign-off-head-facts
    resource: ../../src/sign-off-head-facts.ts
    title: src/sign-off-head-facts.ts, what the comment reads at the head beside the diff
  - id: sign-off-history
    resource: ../../src/sign-off-history.ts
    title: src/sign-off-history.ts, the trust in the comment's edit history
  - id: sign-off-lines
    resource: ../../src/sign-off-lines.ts
    title: src/sign-off-lines.ts, the comment's hidden lines, written and read back
  - id: sign-off-plan
    resource: ../../src/sign-off-plan.ts
    title: src/sign-off-plan.ts, which records a run signs
  - id: sign-off-states
    resource: ../../src/sign-off-states.ts
    title: src/sign-off-states.ts, where each record stands, from the drafts and the comment's lines
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T00:36:52Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:31:39Z" }
  - { by: "human:jjloneman", at: "2026-12-25T06:16:16Z" }
---

# How okf-check.yml keeps a sign-off comment on the pull request

`/okf verify` signs a pull request's drafts off from a comment (see [How a record is signed off from GitHub](sign-off-from-github.md)), but nothing on the pull request said so: a reviewer had to know the command, type a record's path by hand, and know which records a comment could sign. [#302] asked for one comment, kept up to date, that lists them and says how.

## Decision

As of 2026-12-11, from `.github/workflows/okf-check.yml`[^okf-check-yml], `src/review-comments.ts`[^review-comments], `src/sign-off-comment.ts`[^sign-off-comment] and `src/sign-off-comment-text.ts`[^sign-off-comment-text]:

- **`okf-check.yml`'s `review-comments` input, off by default, keeps it**, as of [#329][^okf-check-yml]; from [#302] until then it took a second input, `sign-off-comment`, which passed `--sign-off-comment` to `okf review-comments`, beside the review thread for each draft (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).
  - The comments job runs on the pull request's every push, the sign-off commit's included, so the comment follows each change with no new job or trigger.
  - **Rejected:** an input of `okf-sign-off.yml`. That workflow runs only when someone asks to sign, so the comment would never appear before the first command, which is when it's needed.
- **It's posted with the workflow's `GITHUB_TOKEN`, as `github-actions[bot]`**, as the review threads were, as the owner chose on [#302]; as of [#328], the same run posts the `⏳ OKF drafts` status, so the calling job grants `statuses: write` too (see [How the OKF drafts status blocks a merge while drafts wait](drafts-status.md)).
  - A repo that never set up `okf-sign-off.yml` with `commands: true` should leave `okf.signers` empty, or not turn the comment on: with no one in `okf.signers`, the comment gives the terminal step alone, but with anyone named it asks for a `/okf verify` comment that nothing would answer.
  - **Rejected:** the sign-off app's token, which only `okf-sign-off.yml`'s environment holds, so `okf-check.yml` would need its secrets on every pull request run, including runs from branches the environment exists to keep them from.
- **It's the only list of drafts on the conversation**, as of [#329], beside the check's `T001` annotations on the Files changed tab. [#302] first chose to add it to the review threads and never replace them, since resolving a thread was how a draft was left on purpose; [#328] moved that to `/okf leave-draft` and the `⏳ OKF drafts` status, and [#329] removed the threads, which the owner found cluttered PR [#325]'s conversation.
- **It's what a sign-off from GitHub checks**, as [#327] settled on 2026-12-10, since [#326] planned to remove the threads: a hidden line for each record ready to sign off, `<!-- okf-draft: <path> <blob> <commit> -->`, its path percent-encoded, and one naming the commit the list is as of, `<!-- okf-head: <commit> -->`, go before the marker, and `/okf verify` signs only what a line names, from when the comment first showed it[^sign-off-lines][^sign-off-plan].
  - A record's line keeps the commit an earlier run's line names while the record's blob is the same, and, as of [#378], while every path it cites is the same at that commit and the head, by the comparison the sign-off makes, in `src/cited-objects.ts`[^cited-objects][^sign-off-head-facts]; otherwise the commit moves to the head, as it does when GitHub no longer has it, so the sign-off compares the record's cited files with the commit the comment last listed them at, and a sign-off it refused for a cited file's change passes once the comment shows it.
    - The record's row says so, naming the changed files, as `T007` reports them, and a sign-off asked for before the move is still refused, since the line changed after it was asked for, so the race [#317] closed stays closed.
    - A failed comparison fails the comment, which posts `⏳ OKF drafts` as `error`, as its other reads do.
  - **Every other record it lists with a blob, such as one no longer a draft, or no longer in the pull request, with the blob `0`, gets a listed line**, `<!-- okf-listed: <path> <blob> <commit> -->`, which no sign-off reads, so the next run still knows it listed it[^sign-off-states]. It was added so a record whose thread was resolved, then unresolved, kept its commit, as the review of [#327] found; since [#329], it's the comment's memory of what it listed.
    - **Rejected:** taking the commit from the record's review thread, which [#329] removed.
    - **Rejected:** letting the commit move to the head on every run, which steps past the check [#317] added.
    - **Rejected:** keeping the commit and asking for a re-stamp, as until [#378], which [#366] stopped asking for; and keeping it with only the terminal step, which leaves the change unverifiable from a phone.
  - The rows and the lines come from one function, so no line names a record the comment doesn't list, and a record past the size cut loses both; one that comes back names the head, a limit accepted since the cut takes hundreds of records.
  - Only whole lines are read, so a record named like a line can't pass for one.
  - The sign-off trusts the comment only while no one but the bot ever wrote it, by its whole edit history, but for anyone's edit that only checks or unchecks the box, or saves the text unchanged, as of [#332] (see [How a record is signed off from GitHub](sign-off-from-github.md)). **A comment someone else edited is replaced**: the next run posts a new one, then edits the old one to say it was replaced, dropping its marker, so a failure between the two leaves the newest, trusted one for the next run to find[^sign-off-comment-run].
    - The new one keeps the commits of the newest revision only the bot wrote, before the first edit by anyone else, never a line someone else wrote, passing over a revision of the bot's whose text was deleted, so an edit alone can't move a record's commit to the head; deleting the text of the bot's revisions before the edit still can, when the newest one left doesn't list the record, a limit the review of [#327] accepted, since what was deleted can't be read[^sign-off-history].
  - **Rejected:** editing an untrusted comment back, whose history would still hold the other person's edit, so no sign-off would ever trust it again.
- **With `sign-off-checkbox: true`, it offers a checkbox that verifies every record marked "not verified" or "verify again"**, as of [#332], with renewals as of [#378], which `okf-sign-off.yml`'s `checkbox` answers[^sign-off-checkbox][^sign-off-comment-steps].
  - As of 2026-12-12 and [#257], it's labeled `Verify every draft marked "not verified"`, which points at the rows' own words, since `okf-sign-off.yml` matches the line word for word, so it can't hold a count; until then it was labeled `Sign off every record listed as ready`, which still reads as the same box, so checking it in a comment written before an upgrade keeps the comment trusted until the OKF check writes it again, though it starts no sign-off; each line keeps its own label when the trust check compares two versions, so swapping the older box for the new one, checked, is a change, not a check[^sign-off-checkbox].
    - The new label makes the release a `minor`, the breaking change in 0.x: an older `okf-sign-off.yml` with this version never starts a job from the box, so a caller moves the workflow's pin and its `okf-version` together; and on the pull request that changes the label, the box starts no job until it merges, since `main`'s `okf-sign-off.yml` still matches the old label, so that pull request is verified in a terminal.
    - As of [#378], it's labeled `Verify every record marked "not verified" or "verify again"`, since it signs renewals too; `okf-sign-off.yml` matches this label and the one before it, so a comment an older okf-check wrote still starts a job, and the older ones still read as the same box (see [How a record is signed off from GitHub](sign-off-from-github.md)).
  - It goes after the records' rows and the line saying what verifying does, then "Or post a comment:" and the commands, as of 2026-12-12 and [#257]; until then it went before the steps, with a line saying the GitHub mobile app can't tick it, so post `/okf verify all` there instead. The owner checked it in the GitHub mobile app on 2026-12-12, on [#359], and it signed off end to end, so that line went, and `/okf verify all` is no longer the only way to verify from a phone.
  - It shows only while someone is in `okf.signers` and the comment keeps a ready line `all` would sign, a renewal's or one not left by `/okf leave-draft`, unless the repo blocks drafts, so a box never shows that would sign nothing; its length counts against GitHub's limit like the steps.
  - The OKF check always writes it unchecked, so each of its runs clears a check, the sign-off commit's included.
  - `/okf leave-draft` keeps it as the person left it, checked or not, and drops it once every ready line is left, matching what the next run would write.
  - It's opt-in, apart from `review-comments`, since a caller must also add `edited` to its `issue_comment` types, or the box would do nothing.
- **A record's line carries two tokens after its commit, as of [#328]**[^sign-off-lines]: `blocked`, under `okf.drafts: block`, and `left <login> <comment ID>`, once `/okf leave-draft` leaves it, which that run writes with the job's own `GITHUB_TOKEN`, so the comment stays the bot's alone (see [How a record is left as a draft from GitHub](leave-draft.md)).
  - A run keeps a `left` from the comment's text only while the comment is trusted and the record's blob is the same, so a push that changes the record asks again, and a replaced comment starts with none.
  - A `left` record's row says who left it, linking their command, and that naming it with `/okf verify <path>` signs it anyway, and its line stays, so a sign-off can still check it.
  - Under `okf.drafts: block`, a record left either way still counts as waiting, since it can't merge until it's signed off.
  - **A comment-level line, `<!-- okf-unreachable: <n> -->`, counts the records that wait but have no line**, such as one cut for length, so `/okf leave-draft` never reads the comment as having nothing left waiting while one does.
- **A pull request from a fork gets no comment**, as it got no review threads, since its token can't write, so its drafts are annotations alone; the owner chose on [#302] to document that rather than work around it.
- **Each record is listed once, by its title linked to its file in the diff, then its path, or by its path alone, linked, for one with no title**, as of [#364], and says where it stands[^sign-off-comment][^sign-off-states][^sign-off-comment-rows]:
  - **not verified**, when the pull request changes it, at its blob at the head, and only such a record, or one left as a draft, gets a hidden line; as of 2026-12-12 and [#257], the row says why, in the order it happened (see [How okf-tools words what people read](writing.md))[^sign-off-comment-rows]:
    - "not verified: new in this pull request" when GitHub's files API lists the file as `added`[^github-files][^sign-off-states];
    - "not verified: edited in this pull request" for one the base branch holds with no facts of an earlier sign-off, which doesn't claim it was never verified, since a record set back to draft without a re-stamp keeps its `verified` entry;
    - "not verified: changed since `<actor>` verified it on `<date>`", the date in words, for one verified before, naming the actor whole, such as `human:jjloneman`, since OKF §7 makes its id an opaque string, not a GitHub login, and its `human:` scheme is what makes the sign-off human-reviewed (§5.3);
    - until then it said "needs a sign-off", or "needs a new sign-off" for one signed off before;
    - under the row of one signed off before, a folded `<details>` block, "Why it needs verifying again", named "Why it needs a sign-off" until 2026-12-12, gives its last sign-off, when it was marked as changed and by whom, the recorded reason, and each changed source linked to its diff, as of [#329], the facts its review thread gave (see [How okf-check.yml shows drafts on a pull request](review-comments.md))[^sign-off-comment-text];
    - as of [#378], a draft's row also names the files it cites that changed since it was written, as `T007` reports them, at most three, then a count; until then it didn't, so a record whose cited files changed since was still marked "not verified", and the run then refused it, as [#317] accepted;
  - **verify again**, as of [#378], for a record still signed off that `T007` notes for a committed change to a file it cites, the pull request's own or not, since a signed-off record has no `T001` and `okf verify` renews its sign-off since [#366]: "verify again: `<actor>` verified it on `<date>`, then `<file>` changed", with an `okf-renew` line at its blob at the head, read for a record outside the diff, so `/okf verify all` and the box verify it, while `/okf leave-draft` never leaves it[^sign-off-states][^sign-off-head-facts];
    - it never counts as waiting, since `T007` is a notice and a branch may merge with one (see [How the OKF drafts status blocks a merge while drafts wait](drafts-status.md));
    - once `T007` no longer notes it, its row says "✅ no longer needs verifying again", from its listed `okf-renewed` line;
    - when the change is in a commit the head doesn't hold, such as on the base branch alone, which the sign-off can't see, its row says to merge the base branch in, with no line; `okf check` says which commits those are, from git in its own checkout, so the comment asks GitHub nothing for them (see [How okf-check.yml shows drafts on a pull request](review-comments.md));
    - the comment is posted for one even on a pull request with no draft, since otherwise a renewal would need a terminal;
    - **Rejected:** leaving it to a terminal, which the owner can't reach from a phone;
    - the lines are new kinds, which an older okf-check or sign-off reads past;
  - **left as a draft** when its line says `left` at its blob, as of [#328], naming who, linking their command, and giving `/okf verify <path>` to verify it anyway, since `/okf verify all` skips it;
  - **not changed by this pull request**, so it can't be signed off from the conversation, with the terminal step: run `okf verify` and push;
  - **✅ no longer a draft**, or **no longer in this pull request**, for a record the comment's lines named and the run no longer reports, so the list shows what was done; a record is no longer in the pull request once its diff doesn't hold it, or GitHub lists it as removed, since a removed file's blob is the base branch's[^github-files].
  - **The title, as of [#364],** is the record's `title` at the head, which OKF §4.1 makes an optional display name for humans, read through GitHub's contents API ten files at a time, for at most the first 100 records by path, so a pull request with many drafts spends at most a tenth of the 1,000 requests an hour GitHub gives a repo's `GITHUB_TOKEN`, the rest listed by path, since the comments job has no checkout of the head: it checks out nothing with `okf-version`, and the merge ref without it[^sign-off-comment-run][^okf-check-yml]:
    - only a record the diff holds gets one, since the title is the row's link; a record outside the diff, or no longer in the pull request, starts with its path as before, so a title never starts a list item, where a leading `#` or `>` would act as markup;
    - it's set on one line, cut before the first character, as a reader sees one, that would take it past 200 UTF-16 code units, before it's escaped, so one long title, even one of letters stacked with combining marks, can't push the other rows out and an emoji is never split, and escaped so it can't end the link, open a code span, a tag or a comment, or mention anyone[^draft-wording];
    - a file the run can't use, with no frontmatter, no title or a null or empty one, such as `title: ~`, which the frontmatter reader reads as none as of [#371], as OKF §11.2 says, while a title quoted as `"null"` is the text `null`, over 1 megabyte, a symlink, or not UTF-8, gives the row its path alone; a read GitHub fails fails the comment and posts `⏳ OKF drafts` as `error`, as the comment's other reads do, so a passing error never flips a row's start back and forth;
    - the path stays after the title, since `/okf verify <path>` and `/okf leave-draft <path>` take it;
    - `/okf leave-draft` reads the title back from the row, since the hidden line doesn't hold it, and finds a row by the title's escaped form, so another record's text can't pass for the row (see [How a record is left as a draft from GitHub](leave-draft.md));
    - the new start makes the release a `minor`, the breaking change in 0.x: an older okf running `/okf leave-draft`, such as `okf-sign-off.yml` pinned to an older `okf-version` than `okf-check.yml`'s, can't find a titled row, so it says to ask again; a caller moves the two pins together;
    - **Rejected:** the `description` folded under each row, since descriptions run to hundreds of characters, against GitHub's comment length limit;
    - **Rejected:** carrying the title in `okf check --review-file`'s drafts, which name only reported drafts, not a settled record's row, and would change the file the two jobs share;
    - **Rejected:** carrying it in the hidden line, which `okf sign-off` checks a record against, so a new format would break older comments.
  - Under `okf.drafts: block`, the line under the heading adds that the repo blocks drafts, so they can't merge as drafts, as of 2026-12-12; until then a line after the steps said so[^sign-off-comment-steps].
  - A test plans `/okf verify all` from the lines of the comment a run posts, read back as a sign-off reads them, and `/okf leave-draft all` against the comment's own states, across the states a record can be in, and checks they agree, so the comment never offers a record either command would refuse at the commit it lists them at.
  - **A line says the list is as of that commit**, linked, as of 2026-12-10 and [#303]: the list is the comments job's view at that push. As of 2026-12-12 and [#257], it's its own line after the steps, "As of `<commit>`. Updates on each CI run.", where until then the summary line under the heading ended with it.
    - As of [#328], `/okf leave-draft` edits it between pushes, marking each record it leaves and rewriting the heading's count and the line under it, with the same writers, while a record signed off since shows as it was until the next CI run; until 2026-12-12 it rewrote the summary's waiting count.
    - As of 2026-12-12, it reads the pull request's page from the "As of" line's link, and the signers back from the line under the heading, and refuses a comment that isn't in this layout, such as one an older okf-check wrote, saying to ask again once the OKF check has run again[^sign-off-comment-text].
    - **Rejected:** keeping every edit to the next CI run, as [#303] chose, since the `⏳ OKF drafts` status would then block a merge until a push no one needs to make.
- **It leads with the status, then who acts, then how**, as of 2026-12-12 and [#257], reworded by the rules in `docs/writing.md` with one verb, "verify", the word the person posts and the key the record gains (see [How okf-tools words what people read](writing.md))[^sign-off-comment-steps]:
  - a heading counting the drafts waiting, "## 📝 1 draft to verify", or "## 📝 Draft records" once none waits, in place of "## 📝 Draft records" and a summary line counting the drafts, those waiting and those ready to sign off here;
  - under it, who must verify, each login set as code so no one is mentioned, or leave them as drafts, before the pull request can merge, and that the `⏳ OKF drafts` check fails until then, such as "`jjloneman` needs to verify it, or leave it as a draft, before this pull request can merge. Until then the `⏳ OKF drafts` check fails."; until then a **Who can** line after the commands named them, adding that they need write access, which the comment no longer says.
- **It gives the command to post**, in a code block to copy, only when someone in `okf.signers` on the default branch could post it[^config][^sign-off-comment-steps]:
  - after the rows, "Verifying says you read it and it's right. It adds your name to the draft in a commit on this branch.", or "you read them and they're right" and "to each draft" for more than one, as of 2026-12-12;
  - `/okf verify all`, under "To verify, post a comment:", or "Or post a comment:" after the checkbox;
  - then, as of 2026-12-10, `/okf leave-draft all`, as of 2026-12-12 under "To merge it as a draft on purpose," with why on the next lines; left out under `okf.drafts: block`, since a blocked draft can't merge as one (see [How a record is left as a draft from GitHub](leave-draft.md));
  - a bullet for some drafts, their paths in place of `all`, split by commas, and one for the terminal, run `okf verify` and push;
  - until 2026-12-12, a last line said the next CI run updates the comment, and `/okf leave-draft` as soon as it leaves a record; the "As of" line now says only the first;
  - with no one in `okf.signers`, the terminal step alone, since a command no one may post would only be refused.
  - It reads `okf.signers` at the default branch's commit, as `okf sign-off` does, never the pull request's, so a pull request can't change who the comment names.
- **No record's own command line is given in a thread any more**: from [#302] until [#329], each review thread gave its record's `/okf verify <path>` and, as of 2026-12-10, `/okf leave-draft <path>` lines to post on the conversation, and with `thread-replies: true` a reply to post in the thread (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)); the threads went, and with them those lines.
- **One comment for each pull request, edited in place**: a later run finds it by its hidden marker, `<!-- okf-check: sign-off-comment -->`, on its last line, in the newest comment by the bot that holds it, reading every page of the conversation's comments, so no one else's comment can stand in for it[^github-comments].
  - It's first posted once a draft the pull request changes is reported, or, as of [#378], a record to verify again, and never on one that never had either; a draft it doesn't change, such as a record in scope for citing a changed file, is listed once there's a comment, but posts none on its own.
  - **Its rows come from the drafts the run reported and the comment's own lines**, read only from a comment no one but the bot ever wrote, so the lines, not the threads, are what it remembers of what it listed, as of [#329][^sign-off-states].
  - **Once nothing is waiting**, it says so with a ✅, the commit it checked, linked, and when, in words to the minute in UTC, and keeps the rows that say what happened to each record.
  - A run that would change only that time leaves the comment alone, so a quiet push doesn't edit it.
  - Past 60,000 characters, under GitHub's limit of 65,536, the folded blocks are dropped first, as of [#329], then the rows with their lines, with a line counting the rest, so the head line and the marker are never lost, and no record loses its row to make room for a block.
  - A comment that can't be read or posted prints why and leaves the run passing, since the check's annotations still show each draft, but posts the `⏳ OKF drafts` status as `error`, as of [#328], so a merge never passes on a list that wasn't written.

## Why

- A reviewer on a phone can sign the drafts off, or leave them as drafts, by copying one line, without knowing the command or a path.
- A sign-off checks the comment the reviewer reads, by lines only the bot wrote, so moving off the threads adds no way to sign something the comment never showed.

## Consequences

- A caller turns it on with `review-comments: true`, and as of [#329] drops `sign-off-comment`, since passing an input the workflow no longer has fails the whole run; it needs a version of okf-tools whose `okf review-comments` keeps the comment with no flag. As of [#327], a caller of `okf-sign-off.yml` needs it, and a comment an older okf-check wrote has no lines, so it signs nothing until the OKF check runs again.
- This repo's own pull requests run it first, as `ci.yml`'s `okf` job calls `okf-check.yml` from the same commit.

## Links

- [#302] — the issue: the comment, its identity, the threads kept until [#329], forks, and the line in each thread.
- [#210] — the tracker for signing off from GitHub.
- [#207] — the approve step, a non-required check.
- [#295] — a reply in a thread that signs it off, which `thread-replies` offered until [#329].
- [#303] — `/okf leave-draft`, filed from [#302], which added its lines here and the commit the list is as of.
- [#317] — the sign-off's check on what a record cites, which this list doesn't make.
- [#326] — removing the review thread for each draft, which made this comment what a sign-off checks.
- [#327] — the hidden lines and the trust in the comment's edit history, settled on 2026-12-10.
- [#332] — the checkbox, and the one edit by someone else the comment's trust allows.
- [#257] — the end-to-end sign-off on a scratch pull request, whose run on 2026-12-12 reworded the comment with one verb, "verify", a status heading, a reason on each row, and the checkbox after the rows.
- [#364] — each row's title, read at the head and linked into the diff, then its path, settled on 2026-12-12.
- [#371] — a null or empty title read as none by the frontmatter reader, which replaced the comment's own check for one.
- [#359] — the scratch pull request where the owner checked the box in the GitHub mobile app on 2026-12-12.
- [#328] — the `⏳ OKF drafts` status, the `blocked` and `left` tokens, the unreachable count, and `/okf leave-draft` editing the comment.
- [#329] — removing the review threads, which made this comment the only list, folded `sign-off-comment` into `review-comments`, and added the folded block under each row, settled on 2026-12-11.
- [#325] — the pull request whose threads cluttered its conversation.
- [#208] — the dashboard, an issue that lists what needs verifying on the default branch, where this comment lists one pull request's own (see [How okf dashboard lists the records to verify](dashboard.md)).
- [#366] — `T007` as a notice that `okf verify` answers, never a re-stamp.
- [#378] — moving a line's commit when a cited file changed, and the "verify again" rows, settled on 2026-12-12.
- [#386] — keeping each sign-off in a record's history, which will change how a renewal is written.
- [How a record is signed off from GitHub](sign-off-from-github.md) — what `/okf verify` signs.
- [How a record is left as a draft from GitHub](leave-draft.md) — what `/okf leave-draft` leaves.
- [How okf-check.yml shows drafts on a pull request](review-comments.md) — the annotations beside it, the folded block's layout, and why the threads went.
- [How okf-tools words what people read](writing.md) — the rules the comment was reworded by.

[^cited-objects]: `src/cited-objects.ts`, the comparison of a record's cited files, shared with the sign-off.

[^okf-check-yml]: `.github/workflows/okf-check.yml`, the reusable workflow.

[^review-comments]: `src/review-comments.ts`, the `okf review-comments` command.

[^sign-off-comment]: `src/sign-off-comment.ts`, the comment's plan and text.

[^sign-off-comment-run]: `src/sign-off-comment-run.ts`, which posts, edits or replaces the comment.

[^sign-off-comment-text]: `src/sign-off-comment-text.ts`, the comment's text, its folded blocks and lines, and the leave-draft rewrite.

[^sign-off-checkbox]: `src/sign-off-checkbox.ts`, the checkbox and the edit that only toggles it.

[^sign-off-head-facts]: `src/sign-off-head-facts.ts`, what the comment reads at the head beside the diff.

[^sign-off-plan]: `src/sign-off-plan.ts`, which records a run signs.

[^sign-off-history]: `src/sign-off-history.ts`, the trust in the comment's edit history.

[^sign-off-lines]: `src/sign-off-lines.ts`, the comment's hidden lines, written and read back.

[^config]: `src/config.ts`, which lists `okf.signers`.

[^sign-off-states]: `src/sign-off-states.ts`, where each record stands, from the drafts and the comment's lines.

[^draft-wording]: `src/draft-wording.ts`, a record's own text and title set so nothing in it acts as markup.

[^github-comments]: `src/github-comments.ts`, the comments on the conversation.

[^github-files]: `src/github-files.ts`, the changed files, which are added and which are removed.

[^sign-off-comment-rows]: `src/sign-off-comment-rows.ts`, the comment's rows and why each draft isn't verified.

[^sign-off-comment-steps]: `src/sign-off-comment-steps.ts`, the comment's heading, the line under it and its steps.

[#207]: https://github.com/jjloneman/okf-tools/issues/207
[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#210]: https://github.com/jjloneman/okf-tools/issues/210
[#257]: https://github.com/jjloneman/okf-tools/issues/257
[#295]: https://github.com/jjloneman/okf-tools/issues/295
[#302]: https://github.com/jjloneman/okf-tools/issues/302
[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#317]: https://github.com/jjloneman/okf-tools/issues/317
[#325]: https://github.com/jjloneman/okf-tools/pull/325
[#326]: https://github.com/jjloneman/okf-tools/issues/326
[#327]: https://github.com/jjloneman/okf-tools/issues/327
[#328]: https://github.com/jjloneman/okf-tools/issues/328
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#332]: https://github.com/jjloneman/okf-tools/issues/332
[#359]: https://github.com/jjloneman/okf-tools/pull/359
[#364]: https://github.com/jjloneman/okf-tools/issues/364
[#366]: https://github.com/jjloneman/okf-tools/issues/366
[#371]: https://github.com/jjloneman/okf-tools/issues/371
[#378]: https://github.com/jjloneman/okf-tools/issues/378
[#386]: https://github.com/jjloneman/okf-tools/issues/386
