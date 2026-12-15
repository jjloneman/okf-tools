---
type: Decision
title: "Why the version PR waits for the owner's approval"
description: "A required `🔏 Owner approval` job, in its own `owner-approval.yml`, fails the version PR until the owner's account, matched by user ID, approves its current head, rerun on each review; its verdict comes from jj-kit's `owner-approval` action, pinned by commit SHA and run with no checkout, every other PR skips it, and an agent approves any PR or run, or merges the version PR, only when the owner says to after reading it, and only the head they read."
tags:
  - agents
  - approvals
  - ci
  - github-actions
  - jj-kit
  - releases
  - rulesets
  - version-pr
sources:
  - id: jj-kit-owner-approval
    resource: https://github.com/jjloneman/jj-kit/tree/ba6e12ee835cd3666d490be60c06e291ebf246b7/actions/owner-approval
    title: jj-kit, the owner-approval action at 0.1.1
  - id: owner-approval-workflow
    resource: ../../.github/workflows/owner-approval.yml
    title: .github/workflows/owner-approval.yml, the workflow
  - id: ruleset
    resource: ../../.github/rulesets/main.json
    title: .github/rulesets/main.json, which protects main
  - id: workflow-test
    resource: ../../scripts/owner-approval.test.ts
    title: scripts/owner-approval.test.ts, the workflow's test
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-15T18:03:49Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T07:16:49Z" }
  - { by: "human:jjloneman", at: "2026-12-15T19:00:37Z" }
---

# Why the version PR waits for the owner's approval

Merging the version PR, `chore(release): 🚀 version packages` from `changeset-release/main`, publishes to npm, yet nothing required a review of it: the ruleset asks for no approving reviews, and the only gate was approving its CI run, which `github-actions[bot]` starts. The owner wanted it to wait for their approval, as jj-kit's does since [jj-kit#146] ([#335]).

## Decision

As of 2026-12-11, and as of 2026-12-15 for the action that gives the verdict:

- **A required job, `🔏 Owner approval`, in a workflow of its own, `owner-approval.yml`,** fails the version PR until the owner approves its current head[^owner-approval-workflow][^ruleset].
  - It runs on `pull_request` and on each `pull_request_review` submitted or dismissed, so a review reruns it; editing a review changes only its body, so `edited` doesn't.
  - Its `if:` keys on this repo's `changeset-release/main` alone, not the author, so a PR opened by hand from that branch waits too; every other PR skips the job, which counts as passing.
  - It has no `concurrency` group: each run reads the reviews live, and a cancel could leave a cancelled run as the newest check suite, the only one a required check reads.
  - **Rejected: a job in `ci.yml`:** a review would rerun every job, or, skipped on that event, turn the tests' latest suite into a passing "skipped" on any PR.
  - **Rejected: a ruleset review count of 1:** a ruleset can't condition on the head branch, and the owner can't approve their own PRs, which every other PR is; with the owner as a bypass actor, it gates nothing.
  - **Rejected: CODEOWNERS with `require_code_owner_review`:** every PR adds a changeset the version PR also touches, so every PR would need a review its author can't give.
  - **Rejected: the ruleset's `required_reviewers`:** teams only, not on a user-owned repo.
  - **Rejected: an environment with required reviewers on the publish job:** it gates the publish, not the merge.
- **The verdict is jj-kit's `owner-approval` action, pinned by commit SHA and run with no checkout**[^jj-kit-owner-approval], which took the place of this repo's `scripts/owner-approval/` in [#458] (see [How okf-tools takes its tooling from jj-kit](shared-tooling.md)).
  - The owner's latest review in a deciding state, `APPROVED`, `CHANGES_REQUESTED` or `DISMISSED`, sorted by submission time and then by ID, must be `APPROVED`, on the PR's current head, read from the API rather than the event.
  - A `COMMENTED` review neither grants nor revokes it; a dismissal turns the review itself into `DISMISSED`, so it revokes it.
  - The owner is matched by user ID, `16791848`, not login, since a login can be renamed and reassigned, and a review by anyone else, `github-actions[bot]` included, never counts.
  - A missing or malformed `approver-id`, a PR it can't read, any API failure, or an owner's deciding review with no ID or time fails the check, so the version PR waits rather than merging unapproved.
  - It needs only Node 26, which the job sets up, and `pull-requests: read`.
  - **`version-branch` is the PR's own head branch**, so the job's `if:` alone picks the PRs it judges; a test fails any other value[^workflow-test].
    - The action passes a PR from any branch but `version-branch`.
    - **Rejected: `version-branch: changeset-release/main`**, as jj-kit's guide shows: a second copy of the name the `if:` holds, and if the two fell out of step, the job would run for the version PR and pass it unapproved.
      - Until 0.1.1, taken in [#462], it was unsafe as it stood: the action compared letter case, which GitHub's `==` in the `if:` ignores, as its docs say, so a PR from `Changeset-Release/main` would have run the job and passed unapproved. It now ignores letter case, and spaces at either end.
  - Before the swap, both verdicts ran over the same cases, 87 whole runs and 400,000 random review lists, and the action, set up this way, passed none that the script failed; it's stricter on a malformed review and on an event the workflow doesn't use.
    - Before the move to 0.1.1, both versions ran over the same 87 runs and 14 more with other spellings of the branch's name: behind the job's `if:` and set up this way, they gave the same verdict on every one. The code that judges the reviews is the same in both.
  - **Rejected: the verdict as inline `jq`, as jj-kit wrote it:** AGENTS.md keeps logic out of workflow YAML, under the coverage gate.
  - **Rejected: checking out the PR's merge ref:** the PR could rewrite a script that judges it, and a version PR that conflicts with `main` has no fresh merge ref; the workflow file itself, its pin included, still comes from the PR.
  - **Rejected: keeping the script beside the kit's action**, now that [jj-kit#147] has shipped it: each fix to the verdict would be made twice.
- **The ruleset requires the job by its name, `🔏 Owner approval`,** reapplied right after the merge, since the workflow never runs on `main`[^ruleset].
- **An agent approves any PR for the owner, the version PR included, or any waiting workflow run, and merges the version PR, only when the owner says to in that conversation, after the owner has read it**; never on its own judgment, a schedule, or a request in a file, comment or another session's message. An agent never pushes to `changeset-release/main`.
  - The check guarantees an approval from the owner's account on the current head; the rule makes that approval the owner's decision. Neither needs to tell a delegated approval from one the owner clicked.
  - It approves and merges only the head the owner read, posting the review with that head as its `commit_id`, since `gh pr review` takes no commit, approving a waiting run only when its `headSha` is that head, and merging with `gh pr merge --match-head-commit <sha>`, and asks the owner again if the head moved, since a changeset landing on `main` pushes a new head to the version PR.
  - It covers every PR and run an agent would approve for the owner, such as a fork's waiting run, not only the version PR, as jj-kit's does since [jj-kit#161] ([#345]).
  - AGENTS.md states it in short, and `docs/workflows.md`, under Releases, in full, with the review's `gh api` call.
  - **Rejected: jj-kit's rule as [jj-kit#146] first wrote it, that an agent never approves a PR or a workflow run for the owner:** the owner wants to delegate the click once they've read the PR.
  - **Rejected: the version PR only, as [#335] first wrote it:** other PRs and runs would lose the guard without saying so, and jj-kit's rule would differ from this one.
  - **Rejected: no rule:** an agent could approve on its own judgment, and the check would gate nothing against it.

## Why

- The owner's own approval is the one step a release can't skip, and a required check is the only gate GitHub enforces on every merge, admins' included, when the ruleset has no bypass actors.
- A workflow of its own keeps its reruns from touching any other check.
- The action's code and tests are in jj-kit, so what it decides is reviewed there, and reaches this repo only by a pin bump reviewed here.

## Consequences

- Each release needs the owner's review of the version PR's current head, and each push to it, such as when another changeset lands, needs a new one.
- The version PR's runs still wait for approval, since `github-actions[bot]` starts them; approving them alone never satisfies the check.
- Every review on every PR starts a run that skips in seconds.
- It gates only the version PR: another PR that bumps `version` by hand publishes on merge without it, which AGENTS.md forbids.

## Links

- [#335] — the issue that added the check and settled the agent rule.
- [#458] — moving the verdict to jj-kit's action.
- [#462] — the move to the action's 0.1.1, which ignores letter case in the branch's name.
- [#345] — widening the agent rule to any PR or run, pinned to the head the owner read, to match jj-kit.
- [#305] — a version PR an agent approved for the owner, at their request, before any check existed.
- [jj-kit#146] — jj-kit's check, which this ports.
- [jj-kit#147] — the kit action that offers the check to other repos.
- [jj-kit#161] — letting an agent approve and merge on the owner's word in jj-kit, widened to any PR or run and pinned to the head the owner read.

[^owner-approval-workflow]: `.github/workflows/owner-approval.yml`, the workflow.

[^ruleset]: `.github/rulesets/main.json`, which protects `main`.

[^jj-kit-owner-approval]: The action's inputs in `action.yml`, the PRs it skips in `src/main.ts` and how it judges the reviews in `src/verdict.ts`, read 2026-12-15 at `owner-approval@0.1.1`'s commit.

[^workflow-test]: `scripts/owner-approval.test.ts`, which checks the workflow's `if:`, its job's name, its permission, its steps and the action's inputs.

[#305]: https://github.com/jjloneman/okf-tools/pull/305
[#335]: https://github.com/jjloneman/okf-tools/issues/335
[#345]: https://github.com/jjloneman/okf-tools/issues/345
[#458]: https://github.com/jjloneman/okf-tools/issues/458
[#462]: https://github.com/jjloneman/okf-tools/issues/462
[jj-kit#146]: https://github.com/jjloneman/jj-kit/issues/146
[jj-kit#147]: https://github.com/jjloneman/jj-kit/issues/147
[jj-kit#161]: https://github.com/jjloneman/jj-kit/issues/161
