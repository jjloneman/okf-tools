---
type: Decision
title: "How a record is signed off from GitHub"
description: 'A run of the reusable okf-sign-off.yml workflow, from the Actions tab, a /okf verify comment on the pull request, or a tick of the sign-off comment''s checkbox, signs a pull request''s drafts off, and signs again a signed-off record the comment marks "verify again" for a cited file''s change, for the person who asked, through okf sign-off, only when they have write access and a line in okf.signers on the default branch, and only for a record the sign-off comment lists at its text at the head, in a comment no one but the bot ever edited but to toggle its checkbox, and whose cited files haven''t changed since the commit it was first listed at; it signs them off in memory with okf verify''s refusals and commits through GitHub''s API with a GitHub App''s token, so CI runs on the commit, with no checkout, and okf-tools comes from npm, never the pull request''s code.'
tags:
  - actors
  - comments
  - github-actions
  - okf-sign-off
  - pull-requests
  - safety
  - verification
sources:
  - id: cited-objects
    resource: ../../src/cited-objects.ts
    title: src/cited-objects.ts, the comparison of a record's cited files
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which reads okf.signers
  - id: github-comments
    resource: ../../src/github-comments.ts
    title: src/github-comments.ts, the comment and the reaction on the conversation
  - id: github-contents
    resource: ../../src/github-contents.ts
    title: src/github-contents.ts, the file reads and the commit through GitHub's API
  - id: github-objects
    resource: ../../src/github-objects.ts
    title: src/github-objects.ts, the object IDs read through GraphQL
  - id: okf-sign-off-yml
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, the reusable workflow
  - id: record-text
    resource: ../../src/record-text.ts
    title: src/record-text.ts, the checks on a record's text okf verify lists it by
  - id: sign-off-anchors
    resource: ../../src/sign-off-anchors.ts
    title: src/sign-off-anchors.ts, which finds the sign-off comment and reads its lines
  - id: sign-off-checkbox
    resource: ../../src/sign-off-checkbox.ts
    title: src/sign-off-checkbox.ts, the checkbox and the edit that only toggles it
  - id: sign-off-checkbox-ask
    resource: ../../src/sign-off-checkbox-ask.ts
    title: src/sign-off-checkbox-ask.ts, what an edit of the sign-off comment asks
  - id: sign-off-checks
    resource: ../../src/sign-off-checks.ts
    title: src/sign-off-checks.ts, the checks before a sign-off
  - id: sign-off-command
    resource: ../../src/sign-off-command.ts
    title: src/sign-off-command.ts, the okf sign-off command
  - id: sign-off-history
    resource: ../../src/sign-off-history.ts
    title: src/sign-off-history.ts, the trust in the sign-off comment's edit history
  - id: sign-off-lines
    resource: ../../src/sign-off-lines.ts
    title: src/sign-off-lines.ts, the sign-off comment's hidden lines
  - id: sign-off-plan
    resource: ../../src/sign-off-plan.ts
    title: src/sign-off-plan.ts, which records a run signs
  - id: sign-off-records
    resource: ../../src/sign-off-records.ts
    title: src/sign-off-records.ts, the in-memory sign-off and its refusals
  - id: sign-off-renewal
    resource: ../../src/sign-off-renewal.ts
    title: src/sign-off-renewal.ts, which signs a signed-off record again
  - id: sign-off-request
    resource: ../../src/sign-off-request.ts
    title: src/sign-off-request.ts, what a manual run or a comment asks
  - id: sign-off-sources
    resource: ../../src/sign-off-sources.ts
    title: src/sign-off-sources.ts, the check on the files a record cites
  - id: sign-off-tick
    resource: ../../src/sign-off-tick.ts
    title: src/sign-off-tick.ts, which finds a tick in the comment's edit history
  - id: sign-off-yml
    resource: ../../.github/workflows/sign-off.yml
    title: .github/workflows/sign-off.yml, this repo's caller
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-27T20:06:33Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T18:58:12Z" }
  - { by: "human:jjloneman", at: "2026-12-14T03:55:38Z" }
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:31:39Z" }
  - { by: "human:jjloneman", at: "2026-12-16T01:33:50Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
  - { by: "human:jjloneman", at: "2026-12-19T05:35:58Z" }
  - { by: "human:jjloneman", at: "2026-12-25T06:16:16Z" }
  - { by: "human:jjloneman", at: "2026-12-28T00:25:25Z" }
---

# How a record is signed off from GitHub

Signing a record off took a terminal: run `okf verify` and push, or ask an agent to. The owner reviews on a phone, and in the unattended run of 2026-11-28 to 30 every sign-off waited for the owner to type it into each agent's own session. [#210] collects the ideas for signing off from GitHub itself, and [#57] is the first part: the shared core, and a run from the Actions tab. [#226] is the second: a `/okf verify` comment on the pull request.

## Decision

As of 2026-12-03, from `.github/workflows/okf-sign-off.yml`[^okf-sign-off-yml], `src/sign-off-command.ts`[^sign-off-command], `src/sign-off-checks.ts`[^sign-off-checks] and `src/sign-off-records.ts`[^sign-off-records]:

- **One core, `okf sign-off`, and one reusable workflow, `okf-sign-off.yml`, with an input for each way to ask, all off by default**, as the owner chose on [#210], so a caller turns on only the ways it wants.
  - `manual` is a run of the caller's `workflow_dispatch`, with the inputs `pull-request` and `paths`, `all` or records from the repo root split by commas, so a path may hold a space.
  - `commands` is a new comment on a pull request's conversation from the caller's `issue_comment`, as of 2026-12-09, whose first line is `/okf verify all` or `/okf verify` and records read as `paths` is, each path's wrapping backticks dropped[^sign-off-request]; see **Asking with a comment** below.
  - The same input answers `/okf leave-draft`, as of 2026-12-10, which leaves records as drafts by the same checks (see [How a record is left as a draft from GitHub](leave-draft.md)).
  - `thread-replies`, a `/okf verify` or `/okf leave-draft` reply in a draft's review thread through a relay workflow, came on 2026-12-10 and went with the threads in [#329] (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
  - `checkbox` is a person's tick of the checkbox in the sign-off comment, as of 2026-12-11, from the caller's `issue_comment` with `edited` in its types, which asks for `all`[^sign-off-checkbox][^sign-off-checkbox-ask][^sign-off-tick]; see **Asking with the checkbox** below. It takes up [#209]'s checkboxes, as [#332].
  - An approve step is [#207]. As of 2026-12-15, an issue lists every record on the default branch that needs verifying ([#208]; see [How okf dashboard lists the records to verify](dashboard.md)), and as of 2026-12-16, a box there signs one off, on a pull request of its own, by these same checks ([#438]; see [How a record is signed off from the dashboard](dashboard-sign-off.md)).
  - Each way is a workflow input, not an okf config setting, since the caller lists the matching trigger in the same file.
  - **Rejected:** one way only. The owner wanted every way, each opt-in.
- **Who signs is the event's `sender`, whom GitHub names**, never text a request holds[^sign-off-command]:
  - they need write or admin access, read from `GET /repos/{owner}/{repo}/collaborators/{username}/permission`;
  - and a line in `okf.signers`[^config], read from the okf config, `okf.config.json` or the `okf` key of `package.json`, through the contents API at the default branch's commit when the job runs[^sign-off-checks][^github-contents], never the pull request's, so a pull request can't add its own author. That commit is read through the git refs API, `GET /repos/{owner}/{repo}/git/ref/heads/<branch>`, which matches the ref exactly, answering 404 for `heads/ma` when only `main` exists, as probed on 2026-12-03, and the answer's own `ref` is checked too. So no branch or tag named like the default branch can stand in for it: the review of [#57] found git's own lookup by a short name would let a writer list themself, and the review of [#227] found a full ref passed to the contents API left it to how GitHub resolves the name. Reading it when the job runs, not when the run was started, means someone taken out of `okf.signers` while a run waited no longer signs. It maps a login to the actor the `verified` entry names, so `human:jjloneman` needn't be `human:<login>` for every repo. With no line, no one signs from GitHub.
    - Logins match whatever their case, as GitHub's do, so two keys the same but for case are refused as ambiguous, and an Enterprise Managed User's `_shortcode` login is allowed.
    - As of 2026-12-18 ([#505]), both files are read at once at that commit, as [Where okf-tools reads its settings](config-file.md) says: a 404 is an absent file, and any other failure, a file it can't read, or settings in both refuse the sign-off, so an outage can't pass for a repo with no signers.
    - Only `okf.signers` is read there, so another key on the default branch can't stop the signer check; the sign-off still reads the head's whole okf config, as `okf verify` reads its checkout's, so a key the pinned `okf-version` doesn't know there still stops the sign-off.
  - **A run started off the default branch is refused**, and the app's secrets live in an environment only the default branch may deploy to, named by the required `environment` input[^okf-sign-off-yml]. A dispatch runs the starting branch's copy of both workflows, which anyone with write access can change to skip every check, so that copy must never get the secrets, as the review of [#57] found. The refusal is a clear message; the environment is the guard.
  - **A re-run is refused**, since it keeps the first run's `sender` whoever re-runs it, so anyone with write access could otherwise sign off as the signer whose run they re-ran, as the review of [#57] found.
  - **Rejected:** `human:<login>` for anyone with write access, which signs as an actor no repo chose.
- **What they signed is the record's text at the head, as the sign-off comment showed it**, as [#327] settled on 2026-12-10[^sign-off-plan][^sign-off-lines][^sign-off-history][^sign-off-anchors]:
  - okf-check's sign-off comment (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)) holds a hidden line for each record ready to sign off, `<!-- okf-draft: <path> <blob> <commit> -->`, and one naming the head its list is as of, `<!-- okf-head: <commit> -->`; a record is signed only while its line names the record's blob at the pull request's head;
  - the comment must be one no one but the bot ever wrote: posted by it, every revision by it, each revision's text there, and the newest the text GitHub shows now, read from its whole edit history through GraphQL's `userContentEdits`[^github-comments]. Probed read-only on 2026-12-10 against three pull requests' sign-off comments: the edits come newest first, each `diff` holds that revision's whole text, and the oldest is the text first posted, at the comment's `createdAt`. As of [#332], one person's edit keeps its trust: one that only ticks or unticks the checkbox, or saves the text unchanged, judged against the revision before it, so a tick neither breaks a line's run nor replaces the comment[^sign-off-checkbox]. Probed on 2026-12-11 on a scratch pull request: a tick in a web browser is its own revision, by the person, at the time REST's `updated_at` gives, changing `[ ]` to `[x]` and nothing else, line endings and the trailing newline included; a save with the same text adds a revision too;
  - so a line someone wrote into the comment can't pick a record, even after a later bot edit, which GitHub's REST API, naming only the last editor, would hide;
  - when a line showed is the start of the newest unbroken run of revisions holding it, or the comment's post, so a line that left the comment and came back counts from its return;
  - the head is read once, and the blob, the text and the commit all name that commit, never the branch, so a force-push meanwhile can't pass the check on text the run didn't read;
  - so a record changed after the comment listed it, before the next OKF check edits the comment, is refused, and the run says to try again once the check has run;
  - and the line must have shown before the second the run was created, read from the run's own `created_at`, so a run that waited in the queue can't sign a draft listed after the person started it; GitHub's times stop at the second, so the same second counts as after;
  - this proves the line was there to read when the person asked, not that they read it.
  - As of [#328], `all` skips a record whose line in the sign-off comment says `/okf leave-draft` left it, but naming such a record signs it, since naming it asks for exactly that, unless it was left at or after the second the person asked, read from when the comment first showed that `left`, so no one overrides a choice they couldn't have seen[^sign-off-plan].
    - Under `okf.drafts: block`, a `left` line doesn't count, so `all` still signs it.
    - When every record the comment lists was left, `all` says so, and to name a record to sign it off anyway, rather than that the comment lists nothing.
    - Until [#329], `all` also skipped a record whose review thread at that blob was resolved, and refused one named until the thread was unresolved; that veto went with the threads, so the line's `left` is the only one.
  - A pull request with no sign-off comment signs nothing, saying to wait for the OKF check, with `review-comments` on in the `okf-check.yml` call, and so does one whose comment has no head line, as an older okf-check wrote it, or lists a record twice.
  - **Rejected:** the open draft review thread whose marker names the blob, which this record kept until [#327]: [#326] stops okf-check posting a thread for each draft, which the owner found cluttered PR [#325]'s conversation, so the sign-off moved first to the comment that stays, and [#329] removed the threads on 2026-12-11 (see [How okf-check.yml shows drafts on a pull request](review-comments.md)).
  - **Rejected:** trusting the comment's last editor alone, which a person's edit followed by the bot's would pass.
  - **Rejected:** signing any changed record the person names, which could sign text no comment ever showed.
- **And what it cites is the same as when its comment was written**, as [#317] settled on 2026-12-10, for a comment command, a tick and a manual run alike[^sign-off-sources]:
  - Tied to the record's text alone, a later change to a file the record cites was signed over unseen: okf-check edits a comment only when its wording changes, which a cited file's change doesn't do after the first, and the sign-off commit, as the record's newest sign-off, then cleared the `T007` warning under `--strict` that was the only sign of it.
  - The sign-off comment's line for each record names the commit the record was first listed at, kept while its blob stays the same, and the sign-off reads the record's `sources` at the head, keeping each path in the repo by the same code `okf check` resolves them with for `T007`.
  - It compares each cited path's git object ID, a blob for a file and a tree for a folder, at that commit and at the head, read through GraphQL's `object(expression: "<commit>:<path>")`, each expression a variable, a hundred to a query[^github-objects]. Probed on 2026-12-10 with a user token: a file gave its blob ID, a folder its tree ID, and a missing path `null`, as `git rev-parse` gives them; the app's token is assumed to read the same, not checked.
  - A record any of them differs for, or that exists at one commit only, is refused, naming at most three of the files, and saying to check the record against them, then ask again once the OKF check has run, or verify it in a terminal, as of [#378]: the next OKF check moves the record's line to the head when a cited file changed since its commit, by the same comparison, in `src/cited-objects.ts`[^cited-objects], so asking again then passes (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)). `T007` notes the same change, which `okf verify` signs off again without a re-stamp since [#366].
  - The commit itself is read too, and a commit GitHub doesn't have, as after a force-push, refuses the record, since a missing commit reads every path as `null`, the same as a path missing on both sides.
  - A sign-off comment from an older okf-check has no lines, so it signs nothing, saying to run the OKF check again with this release; use one release for both workflows.
  - A failed read refuses every record that cites a file, and signs none of them.
  - `/okf leave-draft` doesn't check, since leaving a record as a draft signs nothing.
  - **Known limitation:** a cited file changed only on the base branch isn't seen, since the sign-off compares the head's trees, while okf-check runs on the merge checkout, where `T007` notes it; the sign-off comment then says to merge the base branch in.
  - **Known limitation:** a path missing at both commits passes, as for a `resource` whose case differs from git's, as `T008` skips a path that never existed.
  - **Known limitation:** a record citing another record, or a folder holding one, is refused after a sign-off commit changes that record, until the next OKF check moves its line.
  - It doesn't match `T007`'s exceptions, such as a change to whitespace alone: any change to a cited path's object refuses the record, and moves its line.
  - **Rejected:** the re-stamp the refusal asked for until [#378], which [#366] stopped asking for, since `generated.at` dates the record's own text in OKF 0.3, and which sent a signed-off record back to draft with its text unchanged. okf-check moving the line's commit instead was rejected on [#317] as a new okf-check path that edited the record's review thread on each push, refusing a command pending then; [#329] removed the threads, and a command pending when the line moves is still refused, so the race [#317] closed stays closed.
  - **Rejected:** the commit as a fourth field of the marker. Older okf's marker pattern is anchored at the comment's end, so an older okf-check would post a second thread for each draft, and this repo's released sign-off, which `sign-off.yml` runs from npm while `ci.yml` runs okf-check from the pull request's code, would refuse every record until the release.
  - **Rejected:** refusing unless the sign-off comment's "as of" commit is the head. It guards only until okf-check runs again, after which the sign-off passes and the signer was never told; each sign-off commit moves the head, refusing a second command until okf-check runs again; and anyone with write access can edit the comment.
  - **Rejected:** the head commit in every marker, rewritten on every push, which edits every thread on every push and refuses every pending command.
  - **Rejected:** requiring okf-check's run on the head to have finished. It too guards only the race, and needs an input naming the caller's workflow or check, and `checks: read` on the app for the checks API (not probed).
  - **Rejected:** running `T007` itself in the sign-off. It judges by git ancestry and each commit's frontmatter, which the sign-off, with no checkout, can't read through the API at a sane cost, and the commits API's `since` is committer time, which [How okf check judges whether a sign-off still holds](trust-rules.md) rejects for `T007`.
  - **Rejected:** leaving the gap, since it opens on most pull requests with review fixes: records are re-stamped after the code, and a later fix to a cited file left the comment as it was.
- **The sign-off is made in memory and committed through GitHub's API, with no checkout**[^sign-off-records][^github-contents], as the owner asked in review on [#57] and [#227] settled on 2026-12-03.
  - Each record is read at the head through the contents API, `GET /repos/{owner}/{repo}/contents/{path}?ref=<head>`, and signed off with `signOffRecord`, the edit `okf verify` makes, at the run's time.
  - It refuses what `okf verify --yes` would refuse or skip, by the same checks on the text `okf verify` lists records by[^record-text], each record on its own so one doesn't stop the rest: a path outside `okf.bundles`, under a name starting with `.`, or inside `okf.exclude`, read from the head's okf config; a symlink; text that isn't UTF-8; frontmatter it can't read or edit, or with no `type` or an empty one, since only a concept is a record (§3.2), which with the dot-folder refusal came in on 2026-12-14 ([#381]); a `generated.at` ahead of the clock, or, as of 2026-12-13, one in no form OKF v0.3 reads (§5), which `okf touch` stamps again ([#383]); and a record already signed off by the signer, unless its line is an `okf-renew` line at its blob, which the comment marks "verify again" for a cited file's change, as of [#378], and which it signs off again as `okf verify` does since [#366][^sign-off-renewal]. A sign-off ahead of the clock is renewed, as `okf verify` renews one.
  - A symlink is found by its blob: the contents API answers a symlink to a file in the repo with the target's text under the link's own blob, as probed on 2026-12-03 against a public repo's symlink, so text whose git blob ID isn't the one GitHub names is refused.
  - A record over 1 megabyte is refused, since the contents API sends no text for one, as its docs say, read on 2026-12-03; so is one GitHub fails to send, on its own.
  - Only the records the run could sign are read, those asked for that the sign-off comment lists, ten at a time, so a pull request with many drafts costs no more reads than the records asked for[^sign-off-plan].
  - The signed records go in one commit through GraphQL's `createCommitOnBranch`, with `expectedHeadOid` set to the head the run read them at, so a branch that moved on meanwhile refuses the commit before anything lands. Its message is `okf verify`'s, from `records.ts`.
  - GitHub documents no request size limit for the mutation, as its schema description and the GraphQL limits page say, read on 2026-12-03; the 1-megabyte read limit bounds each record, and a refused request fails the run with GitHub's reason.
  - **Rejected:** cloning the pull request's history, running `okf verify --yes` on each record, and pushing from the workflow, which [#57] built: the clone fetched every branch's history to read one file, put the pull request's files on the runner's disk, checked the head and pushed in two steps, and needed a git identity step.
  - **Rejected:** the Git Database API's blob, tree, commit and ref calls, which take four requests in place of one mutation that both commits and checks the head.
- **Asking with a comment**[^sign-off-request][^okf-sign-off-yml], as [#226] settled on 2026-12-09:
  - The comment's first line is the command, `/okf verify` in any case and then a space or tab or the line's end, so `/okf verifyall` is no command; the rest of the comment is the person's. Spaces don't split paths, as in `paths`.
  - Only a new comment counts, never an edit, since an admin can edit someone else's comment; and its author must be the event's `sender`, by account ID, whom GitHub names.
  - The person asked when the comment was posted, its `created_at` in the event, so a record the sign-off comment listed after it is refused, as after a manual run's start; the refusal says to post the command again.
  - `issue_comment` runs the default branch's copy of the caller, with `GITHUB_REF` the default branch, as GitHub's events page says, read on 2026-12-09, so the environment lets it deploy and the branch check passes.
  - The job's `if` starts it only for a new comment on a pull request that starts with `/okf verify` or, as of 2026-12-10, `/okf leave-draft`; a test reads the prefixes from the workflow and checks every command the parser reads starts the job. That's a filter, not the guard: it keeps every other comment from minting the app's token. `okf sign-off` reads the comment again and checks the signer itself.
  - So anyone's command starts a job, which mints the token, then only prints why when they aren't a signer. Its concurrency group is its sender's own, so it can't replace a signer's waiting run.
  - **Rejected:** also requiring the comment's `author_association` to be `OWNER`, `MEMBER` or `COLLABORATOR`, which the review of [#226] dropped: GitHub may report another association for a signer with write access, such as a private organization member (assumed, not checked), whose command would then be skipped with no word; keying the concurrency group by sender covers what it guarded there.
  - A command naming no records, or both records and `all`, is refused on the pull request once the signer is checked, so a signer on a phone hears why; a manual run's bad `paths` still only prints, before the signer check.
  - The run reacts to the comment once the signer is checked: a thumbs up when every record asked for was signed, a thumbs down otherwise, a partial sign-off included, beside the comment that lists what was refused[^github-comments]. A failed reaction only prints why. A run that ends before the signer check, or that a newer one of the same sender's replaced, reacts nothing.
  - A comment's run and a manual run on the same pull request by the same person share one concurrency group, by the issue's number or the `pull-request` input and the sender's account ID.
  - A command deleted while its run waits still runs, since the run reads the event, not the comment.
  - A reply `/okf verify` in a draft's review thread runs on `pull_request_review_comment`, whose `GITHUB_REF` is `refs/pull/<n>/merge`, and an environment's branch rule is matched against `GITHUB_REF`, as GitHub's deployments page says, read on 2026-12-09, so the `main`-only environment never gives that run the app's secrets. A relay handed it to a run from the default branch from 2026-12-10 until [#329] removed the threads and the replies (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
  - **Rejected:** letting `refs/pull/*/merge` deploy, which would hand the secrets to the pull request's own copy of the workflow, which this record rejects above.
  - **Rejected:** a reply to anyone who isn't a signer, which [#226] first planned; it would let anyone make the app comment, as the next bullet rules out.
- **Asking with the checkbox**[^sign-off-tick][^sign-off-request][^okf-sign-off-yml], as [#332] settled on 2026-12-11:
  - With `sign-off-checkbox` in `okf-check.yml`, the sign-off comment shows the box, unchecked, while someone is in `okf.signers` and it keeps a line `all` would sign (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)).
  - GitHub's web page checks it, and so does the GitHub mobile app: [#332] noted the app couldn't, so `/okf verify all` was the way to ask from a phone, until the owner checked the box in the app on 2026-12-12, on [#359], and it signed off end to end; as of 2026-12-12 and [#257], the comment no longer says the app can't, and `/okf verify all` is no longer the only way from a phone[^sign-off-checkbox].
  - The job's `if` starts only for a person's edit, on a pull request, of a bot's comment holding the marker and the ticked line; it's a filter, and a test checks it against the code's own line and marker.
    - As of 2026-12-12 and [#257], that line is labeled `Verify every draft marked "not verified"`, in place of `Sign off every record listed as ready`; the older label still reads as the same box, so checking it keeps a comment written before an upgrade trusted, but starts no job until the OKF check writes the comment again; and on the pull request that changes the label, the box starts no job until it merges, since `main`'s `okf-sign-off.yml` still matches the old label, so that pull request is verified in a terminal[^sign-off-checkbox].
    - As of [#378], it's labeled `Verify every record marked "not verified" or "verify again"`, since `all` and the box also sign a record the comment marks "verify again", which is no draft; the job's `if` matches this label and the one before it, so a comment an older okf-check wrote still starts a job, and the pull request that changes the label is again verified in a terminal.
    - **Rejected:** keeping the label while the box also signs renewals, since it would no longer say what it signs; and keeping the box to drafts, which leaves each renewal to be named on its own, slow on a phone.
  - The edit's sender is who asked, as for a comment. `okf sign-off` reads the comment's edit history and finds that person's revision at the event's `comment.updated_at`, compared as a time, that ticks the box and changes nothing else; that revision's time is when they asked.
    - Not there, since GitHub's history may lag the event, it refuses on the pull request once the signer is checked, saying to uncheck the box and check it again, as of 2026-12-12, in place of "untick" and "tick": there's no retry, since the job first installs okf-tools from npm, well after the edit.
    - The sender's own edit at that time that changes anything else ends quietly, as does an edit of a comment but the one the OKF check keeps now; a history whose only edit at that time is someone else's is refused as not caught up.
  - It reacts to nothing, since a reaction on the bot's comment would read as the bot's own, and refuses on the pull request as a comment's run does.
  - The box stays as the person left it until the next OKF check rewrites the comment unchecked, such as the one the sign-off commit starts; a refusal leaves it checked, and the refusal says to uncheck the box and check it again, or post `/okf verify all`.
  - It shares a comment's concurrency group, by pull request and sender.
  - **Rejected:** a bot unticking the box after a run, an edit that would race the OKF check's own rewrite.
  - **Rejected:** trusting any edit by a signer, which would let a signer's edit add a line, the gap the whole-history trust closes.
- **Every record it won't sign is listed in one comment on the pull request**, with why, once the signer is checked; a run that fails the branch, re-run or signer checks only prints why, so no one else can make the app comment on any issue or pull request; a sign-off that refuses nothing posts no comment, since the commit and the sign-off comment's next update show it; one that refuses any names the commit it made. `all` when the sign-off comment marks no draft "not verified" is refused the same way, not passed in silence, saying so in those words as of 2026-12-12.
- **Only an open pull request is signed off**, so a run can't commit to a merged pull request's branch.
- **A GitHub App's token makes the commit**[^okf-sign-off-yml], minted by `actions/create-github-app-token` with only contents and pull requests write.
  - As of [#328], the job also grants its own `GITHUB_TOKEN` `pull-requests: write` and `statuses: write`, passed as `OKF_ACTIONS_TOKEN`, which only `/okf leave-draft` uses, to edit the sign-off comment and post the `⏳ OKF drafts` status (see [How a record is left as a draft from GitHub](leave-draft.md)); a sign-off never uses it.
  - A commit made with `GITHUB_TOKEN` starts no workflow, so the required checks would never report on the sign-off commit, and `main`'s ruleset would block the merge.
  - It also reads actions, for when the run was created.
  - `createCommitOnBranch` commits as the token's owner, the app's bot user, and GitHub signs the commit, so it shows as verified, as the mutation's schema description says, read on 2026-12-03; there's no git identity to set. The `verified` entry names the person.
  - Its actions are pinned by commit SHA, the tag in a comment, not by tag alone as this repo's other workflows are, since the job holds the app's private key and a token that can commit, and a tag can be moved to other code, as the owner asked in review on [#228]; the rest of the repo moves to SHAs with [#69].
  - **Rejected:** pushing with `GITHUB_TOKEN`, then dispatching `ci.yml` on the branch, which leans on a dispatched run satisfying required checks, untried, and costs every caller the same plumbing.
- **The caller passes the app's two secrets by name, and the workflow declares both as required `secrets`**[^okf-sign-off-yml][^sign-off-yml], as [#233] settled on 2026-12-02 after the first real run read an empty client ID.
  - GitHub gives a called workflow only the secrets its caller passes, environment secrets too, and an unpassed one reads as an empty string with no error, as GitHub's [Reuse workflows] page says, read on 2026-12-02: setting `environment` on the called job picks where the values come from, but "the caller workflow must still pass the secret", and it may pass one by name "even if it only exists in the environment".
  - So the caller's `${{ secrets.OKF_SIGN_OFF_CLIENT_ID }}` names the secret, and the called job's environment supplies its value, which wins over a repository or organization secret of the same name; with none in the environment, such a secret's value would be used instead.
  - The values still come from the job's environment, so a run from another branch, which the environment refuses to deploy, still gets neither.
  - `required: true` fails a caller that leaves one out before the job starts; it checks that the caller passed the secret, not that it has a value. Tried on 2026-12-02: a throwaway branch's `push` workflow called this one, passing both by name while they lived only in the `okf-sign-off` environment, so the caller's values were empty; GitHub started the [probe run], and the job was skipped by its own `if`, not refused.
  - A secret the environment lacks, as when `environment` names the wrong one, still reads as empty; `actions/create-github-app-token` then fails, as its v3.4.0 source reads, read on 2026-12-02, saying its `client-id` or `private-key` "must be set to a non-empty string", and the README says to check the environment there.
  - **Rejected:** a step of our own that fails on an empty value with a message naming `environment`, since the token step already fails first with one, and a check in the YAML would break AGENTS.md's rule to keep logic out of it.
  - The secrets must live only in the environment: as repository or organization secrets, a branch's copy of the workflow could drop `environment` and read them.
  - **Rejected:** `secrets: inherit`, which hands the called workflow every secret the caller can read, repository and organization ones included, such as this repo's `NTFY_TOPIC`, and works only across repos in one organization or enterprise, so a caller in another account couldn't use it.
  - **Rejected:** repository secrets, which a run from any branch can read, so a branch's copy of the workflow would get the key.
- **It never runs the pull request's code**: nothing is checked out, and okf-tools is installed from npm at the required `okf-version`, with no install scripts, in the runner's temp folder, so neither the branch's scripts nor its `.npmrc` take part.
  - `npm audit signatures` then checks each package's registry signature, and its provenance where it has one. It doesn't require provenance, so it guards against a tampered download, not a bad publish.
  - **A 7-day release-age floor guards against a bad publish**, as of 2026-12-27 ([#572]): okf-tools pins its own dependencies, but theirs are ranges, so without it npm took the newest match on the day, beside a token that can write to the caller's contents and pull requests. npm's `--min-release-age=7` holds every package back but okf-tools itself, which `--min-release-age-exclude` names, so a caller can take a new release the day it ships[^okf-sign-off-yml].
    - A security fix to an indirect package reaches these jobs 7 days late too, accepted, since a caller that needs one sooner can move to an okf-tools release that pins it, or stop the workflow.
    - **A pinned npm runs the install**, 11.21.3, installed first and called by its path. Tried on 2026-12-27: Node 22's npm, 10.9.9, ignores both options and exits `0`, which would leave the gap open while looking fixed; npm 11.12.1 and 11.16.0 know the floor but not the exclude, so they refuse a new okf-tools; 11.17.0 to 12.2.3 honor both. With the pinned npm, a runner installed 0.9.1, two days old, on Node 22.9.0, 22.24.0 and 26.15.0, and refused its dependencies under a floor of 10,000 days; the extra install took 2 to 3 seconds.
    - The pinned npm is itself installed by Node's own npm with no floor, accepted since its version is exact and it bundles every package it depends on. In the two jobs that hold the app's key, Node's own npm checks its signatures before it runs, which passed on a runner on the same three Node versions on 2026-12-27.
    - **`okf-dashboard.yml`'s sign-off job installs okf-tools with the same commands, and so do its other job and `okf-check.yml`'s two** when they run it from npm, without the signature checks. Those three ran `npm exec` before, which holds okf-tools itself to the floor even when it's excluded, in every version tried that knows the exclude, 11.17.0 to 12.2.3.
    - **Rejected:** failing on an npm too old for the options, which breaks every caller on Node 22.
    - **Rejected:** publishing an `npm-shrinkwrap.json`, which would pin the indirect packages for everyone who installs okf-tools, not only these jobs.
    - **Rejected:** npm's older `--before`, which has no exclude in those versions: okf-tools would have to be installed from a downloaded file, which `npm audit signatures` left out when tried on 2026-12-27.
  - **Rejected:** running the default branch's own okf, as `okf-check.yml` runs the repo's own, since a second checkout's `okf` is found differently in each repo.
- **Forks are refused**: the app can't commit to a fork's branch, and the run won't write to one.
- **One run at a time for each person on each pull request**; the commit goes only over the head the run read, by `expectedHeadOid`, so a branch moved on or force-pushed meanwhile fails the run, which says so on the pull request, listing the records it would have refused anyway, rather than being rewound[^sign-off-command].
  - GitHub keeps only the newest run waiting in a group and cancels the one it replaces, which posts nothing. The README says to start it again.
  - The group is keyed by the sender too, which the review of [#226] added: with one group for the pull request, anyone's command, which starts a job since the `if` doesn't check the signer, would replace a signer's waiting run. Two people's runs may now overlap; each commits only over the head it read, so one whose branch moved on after its read is refused, asking them to try again.
- **Merging records as drafts with no one there**, once the review threads went in [#329], takes `/okf leave-draft`, which writes who left each record on its line in the sign-off comment, and the `⏳ OKF drafts` status then passes (see [How a record is left as a draft from GitHub](leave-draft.md)).

## Why

- A sign-off is the person's call (see [Who verifies a record](who-verifies.md)); naming the sender from GitHub's own event, gating on write access and the default branch's signer list, and refusing text no comment showed keeps it theirs.
- Write access already lets someone commit a `verified` entry by hand, so a sign-off from GitHub is as trustworthy as write access, and no more.
- A manual run is the smallest way to build the core on: no comment to parse, and only people with write access can start one.
- A comment command is what a phone can do in one step, on the pull request the person is already reading; `issue_comment` runs the reviewed copy of the workflow, so it adds no way past the environment.

## Consequences

- A caller adds a short workflow that passes the app's two secrets by name, a GitHub App, an environment only its default branch may deploy to with those secrets, and `okf.signers` on its default branch. A private repo needs a plan with environments.
- This repo's caller, `sign-off.yml`[^sign-off-yml], runs the latest okf-tools from npm, so it signs off only from the release that ships `okf sign-off`; the owner kept `latest` over an exact pin in review on [#57], since only this repo's release workflow publishes, and the signature check covers what npm serves.
- The workflow and `okf sign-off` change together, so a caller pins the workflow's commit and `okf-version` to the same release; [#227]'s change was breaking for that reason, since its workflow no longer pushes and an older `okf sign-off` needs a checkout.
- The run's independent GitHub reads run together: the signer's access and line, the pull request, the run's start, the sign-off comment with its edit history, and then the records, beside the head's okf config.
- The job asks `GITHUB_TOKEN` only for `pull-requests: write` and `statuses: write`, which `/okf leave-draft` alone uses, since the app's token makes every other call[^okf-sign-off-yml]; as of [#329], the app's token no longer replies in or resolves threads.
- **It ran end to end against GitHub itself on 2026-12-12**, for [#257], on scratch pull request [#359], with 0.5.0 from npm and the default branch's `sign-off.yml`:
  - checking the sign-off comment's box in the GitHub mobile app started run [48924961032](https://github.com/jjloneman/okf-tools/actions/runs/48924961032), which committed `3d26b60` as `jjloneman-okf-sign-off[bot]`, committed by `web-flow` and shown as verified, with the record's file mode unchanged, and `⏳ OKF drafts` turned success;
  - `/okf verify all` started run [48943591815](https://github.com/jjloneman/okf-tools/actions/runs/48943591815), which committed `199d160` the same way, signing only the record that waited, and reacted 👍 to the comment;
  - `/okf leave-draft all` started run [48945072638](https://github.com/jjloneman/okf-tools/actions/runs/48945072638), which committed nothing, marked the row left, dropped the box, reacted 👍, and posted `⏳ OKF drafts` success.
- Whether the GitHub mobile app can start a manual run with inputs is unchecked; the comment command covers the phone either way.
- Every comment on an issue or pull request starts a run of the caller, whose job is skipped unless it's a command, and with `edited` in its types, so does every edit of one, the job skipped unless it ticks the sign-off comment's checkbox; a command from a known account who isn't a signer starts a job that mints the app's token, then only prints why.
- Between a caller adding `issue_comment` and running an `okf-version` that has the command, a command does nothing: an older `okf sign-off` exits `0` for any event but `workflow_dispatch`.
- `okf-check.yml`'s `review-comments` input, which held `sign-off-comment` until [#329], lists a pull request's drafts in one comment, with the `/okf verify` and `/okf leave-draft` lines to post and who needs to verify them (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)); as of [#327], a caller of this workflow needs it, since a sign-off reads its lines.

## Links

- [#57] — the shared core and the manual run, where the owner settled [#210]'s decisions on 2026-11-30.
- [#69] — adopting the shared configs and actions, which pins the rest of the repo's actions by SHA.
- [#207] — the approve step, a later way to ask.
- [#208] — the dashboard issue, which lists the records.
- [#438] — signing a record off from its box on the dashboard (see [How a record is signed off from the dashboard](dashboard-sign-off.md)).
- [#209] — comment commands and checkboxes, which [#226] and [#332] built.
- [#210] — the plan for signing off from GitHub, and its options.
- [#226] — comment commands, part 2, which settled the top-level `/okf verify` comment on 2026-12-09.
- [#227] — the sign-off commit through GitHub's API, with no clone, which settled the in-memory sign-off and `createCommitOnBranch` on 2026-12-03.
- [#228] — the pull request that built it, where the owner asked for its actions to be pinned by SHA.
- [#233] — the first real run's empty client ID, which settled that the caller passes the secrets by name.
- [#257] — the end-to-end run on a scratch pull request, which on 2026-12-12 signed off by the box and by `/okf verify all`, and left a draft by `/okf leave-draft all`, and reworded the sign-off comment with the verb "verify".
- [#302] — the comment that lists the drafts and the lines to post.
- [#303] — `/okf leave-draft`, which the same job and input answer.
- [#295] — a reply in a draft's review thread, moved out of [#226], which a relay answered until [#329] (see [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md)).
- [#317] — tying a sign-off to the commit its comment was written for, moved out of [#295], which settled on 2026-12-10 that the sign-off refuses a record whose cited files changed since.
- [#325] — the pull request whose one review thread per draft the owner found cluttered its conversation.
- [#326] — removing those threads, the plan [#327] is the first part of.
- [#327] — checking a sign-off against the sign-off comment's hidden lines and its whole edit history, which settled on 2026-12-10 what a sign-off from GitHub signs.
- [#329] — the last part of [#326], which removed the threads, the resolved-thread veto, the replies and the relay, and folded `sign-off-comment` into `review-comments`, keeping `sign-off-checkbox` working, settled on 2026-12-11.
- [#332] — the checkbox, which settled on 2026-12-11 the one edit a person may make to the sign-off comment.
- [#359] — the scratch pull request where the owner checked the sign-off comment's box in the GitHub mobile app on 2026-12-12, and it signed off end to end.
- [#328] — the `⏳ OKF drafts` status, where `all` learned to skip a record left on its line, and the job's `GITHUB_TOKEN` its two permissions.
- [Reuse workflows] — GitHub's page on passing secrets to a reusable workflow, read on 2026-12-02.
- [probe run] — the throwaway run that showed `required` accepts a secret passed by name that only the environment holds.
- [#366] — `T007` as a notice that `okf verify` answers, never a re-stamp.
- [#378] — the GitHub sign-off's refusal and comment for a record whose cited file changed, which settled on 2026-12-12 that okf-check moves the line's commit, that `all` and the box sign "verify again" records, and the box's new label.
- [#381] — reading only what §3.2 calls a concept as a record, which added the refusals of a path under a dot-folder and of a record with no `type`.
- [#383] — reading every timestamp strictly, which added the refusal of a `generated.at` OKF v0.3 can't read.
- [#386] — keeping each sign-off in a record's history; a renewal still renews the signer's event in place, since a renewal leaves `generated` as it was, so `src/sign-off-renewal.ts` didn't change.
- [#505] — reading the okf config from `okf.config.json` or `package.json`, both at once, at the default branch and the head.
- [#572] — the release-age floor on the installs from npm, found while another repo adopted 0.9.1.

[^cited-objects]: `src/cited-objects.ts`, the comparison of a record's cited files.

[^config]: `src/config.ts`, which reads `okf.signers`.

[^github-comments]: `src/github-comments.ts`, the comment and the reaction on the conversation.

[^github-contents]: `src/github-contents.ts`, the file reads and the commit through GitHub's API.

[^github-objects]: `src/github-objects.ts`, the object IDs read through GraphQL.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, the reusable workflow.

[^record-text]: `src/record-text.ts`, the checks on a record's text `okf verify` lists it by.

[^sign-off-checkbox]: `src/sign-off-checkbox.ts`, the checkbox and the edit that only toggles it.

[^sign-off-checkbox-ask]: `src/sign-off-checkbox-ask.ts`, what an edit of the sign-off comment asks.

[^sign-off-checks]: `src/sign-off-checks.ts`, the checks before a sign-off.

[^sign-off-command]: `src/sign-off-command.ts`, the `okf sign-off` command.

[^sign-off-anchors]: `src/sign-off-anchors.ts`, which finds the sign-off comment and reads its lines.

[^sign-off-history]: `src/sign-off-history.ts`, the trust in the sign-off comment's edit history.

[^sign-off-lines]: `src/sign-off-lines.ts`, the sign-off comment's hidden lines.

[^sign-off-plan]: `src/sign-off-plan.ts`, which records a run signs.

[^sign-off-records]: `src/sign-off-records.ts`, the in-memory sign-off and its refusals.

[^sign-off-renewal]: `src/sign-off-renewal.ts`, which signs a signed-off record again.

[^sign-off-request]: `src/sign-off-request.ts`, what a manual run or a comment asks.

[^sign-off-sources]: `src/sign-off-sources.ts`, the check on the files a record cites.

[^sign-off-tick]: `src/sign-off-tick.ts`, which finds a tick in the comment's edit history.

[^sign-off-yml]: `.github/workflows/sign-off.yml`, this repo's caller.

[#57]: https://github.com/jjloneman/okf-tools/issues/57
[#69]: https://github.com/jjloneman/okf-tools/issues/69
[#207]: https://github.com/jjloneman/okf-tools/issues/207
[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#209]: https://github.com/jjloneman/okf-tools/issues/209
[#210]: https://github.com/jjloneman/okf-tools/issues/210
[#226]: https://github.com/jjloneman/okf-tools/issues/226
[#227]: https://github.com/jjloneman/okf-tools/issues/227
[#228]: https://github.com/jjloneman/okf-tools/pull/228
[#233]: https://github.com/jjloneman/okf-tools/issues/233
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
[#366]: https://github.com/jjloneman/okf-tools/issues/366
[#378]: https://github.com/jjloneman/okf-tools/issues/378
[#381]: https://github.com/jjloneman/okf-tools/issues/381
[#383]: https://github.com/jjloneman/okf-tools/issues/383
[#386]: https://github.com/jjloneman/okf-tools/issues/386
[#438]: https://github.com/jjloneman/okf-tools/issues/438
[#505]: https://github.com/jjloneman/okf-tools/issues/505
[#572]: https://github.com/jjloneman/okf-tools/issues/572
[probe run]: https://github.com/jjloneman/okf-tools/actions/runs/46830375716
[Reuse workflows]: https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows
