---
type: Decision
title: How a record is signed off from GitHub
description: A run of the reusable okf-sign-off.yml workflow signs a pull request's drafts off for the person who asked, through okf sign-off and okf verify --yes, only when they have write access and a line in okf.signers on the default branch, and only for a record whose open draft review comment names its text at the head; a GitHub App's token pushes the commit so CI runs on it, and okf-tools comes from npm, never the pull request's code.
tags:
  - actors
  - github-actions
  - okf-sign-off
  - pull-requests
  - safety
  - verification
sources:
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which reads okf.signers
  - id: okf-sign-off-yml
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, the reusable workflow
  - id: sign-off-checks
    resource: ../../src/sign-off-checks.ts
    title: src/sign-off-checks.ts, the checks before a sign-off
  - id: sign-off-command
    resource: ../../src/sign-off-command.ts
    title: src/sign-off-command.ts, the okf sign-off command
  - id: sign-off-plan
    resource: ../../src/sign-off-plan.ts
    title: src/sign-off-plan.ts, which records a run signs
  - id: sign-off-yml
    resource: ../../.github/workflows/sign-off.yml
    title: .github/workflows/sign-off.yml, this repo's caller
status: draft
generated: { by: okf-tools/0.2.0, at: 2026-12-03T01:31:13Z }
verified: { by: human:jjloneman, at: 2026-12-03T01:29:43Z }
x-okf-restamp-reason: a merge combined two versions, so no sign-off covers the merged text
---

# How a record is signed off from GitHub

Signing a record off took a terminal: run `okf verify` and push, or ask an agent to. The owner reviews on a phone, and in the unattended run of 2026-11-28 to 30 every sign-off waited for the owner to type it into each agent's own session. [#210] collects the ideas for signing off from GitHub itself, and [#57] is the first part: the shared core, and a run from the Actions tab.

## Decision

As of 2026-11-30, from `.github/workflows/okf-sign-off.yml`[^okf-sign-off-yml], `src/sign-off-command.ts`[^sign-off-command] and `src/sign-off-checks.ts`[^sign-off-checks]:

- **One core, `okf sign-off`, and one reusable workflow, `okf-sign-off.yml`, with an input for each way to ask, all off by default**, as the owner chose on [#210], so a caller turns on only the ways it wants.
  - Only `manual` exists so far: a run of the caller's `workflow_dispatch`, with the inputs `pull-request` and `paths`, `all` or records from the repo root split by commas, so a path may hold a space. Comment commands are [#226]; an approve step, [#207]; checkboxes, [#209]; and a dashboard, [#208].
  - Each way is a workflow input, not an `okf` block setting, since the caller lists the matching trigger in the same file.
  - **Rejected:** one way only. The owner wanted every way, each opt-in.
- **Who signs is the event's `sender`, whom GitHub names**, never text a request holds[^sign-off-command]:
  - they need write or admin access, read from `GET /repos/{owner}/{repo}/collaborators/{username}/permission`;
  - and a line in `okf.signers`[^config], read from `package.json` at `refs/remotes/origin/<default branch>`[^sign-off-checks], never the pull request's, so a pull request can't add its own author. The ref is spelled in full, since git reads a tag named `origin/main` before the remote branch, which the review of [#57] found would let a writer list themself. It maps a login to the actor the `verified` entry names, so `human:jjloneman` needn't be `human:<login>` for every repo. With no line, no one signs from GitHub.
    - Logins match whatever their case, as GitHub's do, so two keys the same but for case are refused as ambiguous, and an Enterprise Managed User's `_shortcode` login is allowed.
    - Only `okf.signers` is read there, so another key on the default branch can't stop the signer check; `okf verify` still reads the branch's whole `okf` block, so a key the pinned `okf-version` doesn't know there still stops the sign-off.
  - **A run started off the default branch is refused**, and the app's secrets live in an environment only the default branch may deploy to, named by the required `environment` input[^okf-sign-off-yml]. A dispatch runs the starting branch's copy of both workflows, which anyone with write access can change to skip every check, so that copy must never get the secrets, as the review of [#57] found. The refusal is a clear message; the environment is the guard.
  - **A re-run is refused**, since it keeps the first run's `sender` whoever re-runs it, so anyone with write access could otherwise sign off as the signer whose run they re-ran, as the review of [#57] found.
  - **Rejected:** `human:<login>` for anyone with write access, which signs as an actor no repo chose.
- **What they signed is the record's text at the head, as its draft review comment shows it**[^sign-off-plan]:
  - a record is signed only while it has an open `T001` review thread from `review-comments: true` whose marker names the record's blob as the checkout holds it, and the checkout is the pull request's head;
  - the thread must be on the file its marker names, and its comment edited by no one but the bot, so a marker someone posted or edited by hand can't pick a record, as the review of [#57] found;
  - the blob is read from the checkout, not GitHub's live list of files, so a force-push between the two can't pass the check on text the checkout doesn't hold;
  - so a record changed after its comment, before the next OKF check edits the comment, is refused, and the run says to try again once the check has run;
  - and the comment must have been posted or last edited before the second the run was created, read from the run's own `created_at`, so a run that waited in the queue can't sign a draft posted after the person started it; GitHub's times stop at the second, so the same second counts as after;
  - the sign-off is tied to the record's text, not the commit its comment was written for, so a later change to a file the record cites is signed over unseen; [#226] takes this up, since it ties a sign-off to one comment;
  - this proves the comment was there to read when the person asked, not that they read it; part 2's reply in the thread ties a sign-off to one comment.
  - Of several open threads on one record, the one naming its blob at the head counts.
  - **Rejected:** signing any changed record the person names, which could sign text no comment ever showed.
- **The sign-off is `okf verify --yes --by <actor> <path>`, one record at a time**, each of which commits; `okf sign-off` never pushes, as [#57] asked.
  - One at a time, so a record `okf verify` can't load doesn't stop the rest; each such record is listed as refused.
  - It counts which planned records those commits changed, so a record `okf verify` skips, as one already signed off, is listed as refused too, then writes the outputs `branch`, `head`, the commit it checked, and `signed`, and the workflow pushes over `head`.
- **Every record it won't sign is listed in one comment on the pull request**, with why, once the signer is checked; a run that fails the branch, re-run or signer checks only prints why, so no one else can make the app comment on any issue or pull request; a sign-off that refuses nothing posts no comment, since the pushed commit and the resolved threads show it. `all` with no open draft review comment is refused the same way, not passed in silence.
- **Only an open pull request is signed off**, so a run can't push to, and recreate, a merged pull request's deleted branch.
- **A GitHub App's token pushes the commit**[^okf-sign-off-yml], minted by `actions/create-github-app-token` with only contents and pull requests write.
  - A push with `GITHUB_TOKEN` starts no workflow, so the required checks would never report on the sign-off commit, and `main`'s ruleset would block the merge.
  - It also reads actions, for when the run was created.
  - The commit is the app's bot user's, by its ID, so GitHub links it to the app; `okf sign-off` sets that identity from `OKF_APP_SLUG`, since a lookup in the workflow's YAML would break AGENTS.md's rule to keep logic out of it. The `verified` entry names the person.
  - Its actions are pinned by commit SHA, the tag in a comment, not by tag alone as this repo's other workflows are, since the job holds the app's private key and a token that can push, and a tag can be moved to other code, as the owner asked in review on [#228]; the rest of the repo moves to SHAs with [#69].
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
- **It never runs the pull request's code**: the branch is checked out as data, and okf-tools is installed from npm at the required `okf-version`, with no install scripts, in the runner's temp folder, so neither the branch's scripts nor its `.npmrc` take part.
  - `npm audit signatures` then checks each package's registry signature, and its provenance where it has one. It doesn't require provenance, and okf-tools' own dependencies install at the newest versions their ranges allow, so it guards against a tampered download, not a bad publish.
  - **Rejected:** running the default branch's own okf, as `okf-check.yml` runs the repo's own, since a second checkout's `okf` is found differently in each repo.
- **Forks are refused**: a fork's branch can't be pushed to, and the run won't write to one.
- **One run at a time for each pull request**, so two never push over each other; a run whose pull request moved on after its checkout is refused, and the push goes only over the commit the run checked, with `--force-with-lease`, so a branch deleted, moved on or force-pushed meanwhile fails the run rather than being recreated or rewound.
  - GitHub keeps only the newest run waiting in the group and cancels the one it replaces, which posts nothing; nor does a run whose push fails, which shows only on the Actions tab. The README says to start either again.
- **Merging records as drafts with no one there still works as before**: resolve the review thread, as [How okf-check.yml posts drafts as review comments](review-comments.md) says.

## Why

- A sign-off is the person's call (see [Who verifies a record](who-verifies.md)); naming the sender from GitHub's own event, gating on write access and the default branch's signer list, and refusing text no comment showed keeps it theirs.
- Write access already lets someone commit a `verified` entry by hand, so a sign-off from GitHub is as trustworthy as write access, and no more.
- A manual run is the smallest way to build the core on: no comment to parse, and only people with write access can start one.

## Consequences

- A caller adds a short workflow that passes the app's two secrets by name, a GitHub App, an environment only its default branch may deploy to with those secrets, and `okf.signers` on its default branch. A private repo needs a plan with environments.
- This repo's caller, `sign-off.yml`[^sign-off-yml], runs the latest okf-tools from npm, so it signs off only from the release that ships `okf sign-off`; the owner kept `latest` over an exact pin in review on [#57], since only this repo's release workflow publishes, and the signature check covers what npm serves.
- The checkout clones every branch's whole history to read one file from the default branch, and the run's GitHub reads run one after another; [#227] makes the sign-off commit through GitHub's API instead, with no clone, and runs the independent reads together.
- Whether the GitHub mobile app can start a manual run with inputs is unchecked; the comment commands of [#226] cover the phone either way.

## Links

- [#57] — the shared core and the manual run, where the owner settled [#210]'s decisions on 2026-11-30.
- [#69] — adopting the shared configs and actions, which pins the rest of the repo's actions by SHA.
- [#207] — the approve step, a later way to ask.
- [#208] — the dashboard issue, a later way to ask.
- [#209] — comment commands and checkboxes, a later way to ask.
- [#210] — the plan for signing off from GitHub, and its options.
- [#226] — comment commands, part 2, which also ties a sign-off to the commit its comment was written for.
- [#227] — the sign-off commit through GitHub's API, with no clone.
- [#228] — the pull request that built it, where the owner asked for its actions to be pinned by SHA.
- [#233] — the first real run's empty client ID, which settled that the caller passes the secrets by name.
- [Reuse workflows] — GitHub's page on passing secrets to a reusable workflow, read on 2026-12-02.
- [probe run] — the throwaway run that showed `required` accepts a secret passed by name that only the environment holds.

[^config]: `src/config.ts`, which reads `okf.signers`.

[^okf-sign-off-yml]: `.github/workflows/okf-sign-off.yml`, the reusable workflow.

[^sign-off-checks]: `src/sign-off-checks.ts`, the checks before a sign-off.

[^sign-off-command]: `src/sign-off-command.ts`, the `okf sign-off` command.

[^sign-off-plan]: `src/sign-off-plan.ts`, which records a run signs.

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
[Reuse workflows]: https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows
[probe run]: https://github.com/jjloneman/okf-tools/actions/runs/46830375716
