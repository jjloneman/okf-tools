---
type: Decision
title: "Why the version PR waits for the owner's approval"
description: "A required `🔏 Owner approval` job, in its own `owner-approval.yml`, fails the version PR until the owner's account, matched by user ID, approves its current head, rerun on each review; its verdict is a tested script run from the default branch with no install, every other PR skips it, and an agent approves any PR or run, or merges the version PR, only when the owner says to after reading it, and only the head they read."
tags:
  - agents
  - approvals
  - ci
  - github-actions
  - releases
  - rulesets
  - scripts
  - version-pr
sources:
  - id: owner-approval-workflow
    resource: ../../.github/workflows/owner-approval.yml
    title: .github/workflows/owner-approval.yml, the workflow
  - id: ruleset
    resource: ../../.github/rulesets/main.json
    title: .github/rulesets/main.json, which protects main
  - id: run
    resource: ../../scripts/owner-approval/run.ts
    title: scripts/owner-approval/run.ts, which reads the PR and prints the verdict
  - id: verdict
    resource: ../../scripts/owner-approval/verdict.ts
    title: scripts/owner-approval/verdict.ts, which judges the reviews
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-11T21:01:16Z" }
verified: { by: "human:jjloneman", at: "2026-12-15T00:16:23Z" }
---

# Why the version PR waits for the owner's approval

Merging the version PR, `chore(release): 🚀 version packages` from `changeset-release/main`, publishes to npm, yet nothing required a review of it: the ruleset asks for no approving reviews, and the only gate was approving its CI run, which `github-actions[bot]` starts. The owner wanted it to wait for their approval, as jj-kit's does since [jj-kit#146] ([#335]).

## Decision

As of 2026-12-11:

- **A required job, `🔏 Owner approval`, in a workflow of its own, `owner-approval.yml`,** fails the version PR until the owner approves its current head[^owner-approval-workflow][^ruleset].
  - It runs on `pull_request` and on each `pull_request_review` submitted or dismissed, so a review reruns it; editing a review changes only its body, so `edited` doesn't.
  - Its `if:` keys on this repo's `changeset-release/main` alone, not the author, so a PR opened by hand from that branch waits too; every other PR skips the job, which counts as passing.
  - It has no `concurrency` group: each run reads the reviews live, and a cancel could leave a cancelled run as the newest check suite, the only one a required check reads.
  - **Rejected: a job in `ci.yml`:** a review would rerun every job, or, skipped on that event, turn the tests' latest suite into a passing "skipped" on any PR.
  - **Rejected: a ruleset review count of 1:** a ruleset can't condition on the head branch, and the owner can't approve their own PRs, which every other PR is; with the owner as a bypass actor, it gates nothing.
  - **Rejected: CODEOWNERS with `require_code_owner_review`:** every PR adds a changeset the version PR also touches, so every PR would need a review its author can't give.
  - **Rejected: the ruleset's `required_reviewers`:** teams only, not on a user-owned repo.
  - **Rejected: an environment with required reviewers on the publish job:** it gates the publish, not the merge.
- **The verdict is a tested script, `scripts/owner-approval/`, run from the default branch with no install**[^run][^verdict].
  - The owner's latest review in a deciding state, `APPROVED`, `CHANGES_REQUESTED` or `DISMISSED`, sorted by submission time and then by ID, must be `APPROVED`, on the PR's current head, read from the API rather than the event.
  - A `COMMENTED` review neither grants nor revokes it; a dismissal turns the review itself into `DISMISSED`, so it revokes it.
  - The owner is matched by user ID, `16791848`, not login, since a login can be renamed and reassigned, and a review by anyone else, `github-actions[bot]` included, never counts.
  - A missing input, a PR it can't read, or any API failure fails the check, so the version PR waits rather than merging unapproved.
  - The script and the GitHub client it shares with the spec watch import nothing from `node_modules`, which a test checks, so the job needs only Node.
  - **Rejected: the verdict as inline `jq`, as jj-kit wrote it:** AGENTS.md keeps logic out of workflow YAML, under the coverage gate.
  - **Rejected: checking out the PR's merge ref:** the PR could rewrite the script that judges it, and a version PR that conflicts with `main` has no fresh merge ref; the workflow file itself still comes from the PR.
  - **Rejected: waiting for the kit action [jj-kit#147] proposes:** it has no date; moving to it later swaps the step for the action.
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
- The script runs from `main`, with tests beside it, so what it decides is reviewed like any other code.

## Consequences

- Each release needs the owner's review of the version PR's current head, and each push to it, such as when another changeset lands, needs a new one.
- The version PR's runs still wait for approval, since `github-actions[bot]` starts them; approving them alone never satisfies the check.
- Every review on every PR starts a run that skips in seconds.
- It gates only the version PR: another PR that bumps `version` by hand publishes on merge without it, which AGENTS.md forbids.

## Links

- [#335] — the issue that added the check and settled the agent rule.
- [#345] — widening the agent rule to any PR or run, pinned to the head the owner read, to match jj-kit.
- [#305] — a version PR an agent approved for the owner, at their request, before any check existed.
- [jj-kit#146] — jj-kit's check, which this ports.
- [jj-kit#147] — a kit action that would offer the check to other repos.
- [jj-kit#161] — letting an agent approve and merge on the owner's word in jj-kit, widened to any PR or run and pinned to the head the owner read.

[^owner-approval-workflow]: `.github/workflows/owner-approval.yml`, the workflow.

[^ruleset]: `.github/rulesets/main.json`, which protects `main`.

[^run]: `scripts/owner-approval/run.ts`, which reads the PR and prints the verdict.

[^verdict]: `scripts/owner-approval/verdict.ts`, which judges the reviews.

[#305]: https://github.com/jjloneman/okf-tools/pull/305
[#335]: https://github.com/jjloneman/okf-tools/issues/335
[#345]: https://github.com/jjloneman/okf-tools/issues/345
[jj-kit#146]: https://github.com/jjloneman/jj-kit/issues/146
[jj-kit#147]: https://github.com/jjloneman/jj-kit/issues/147
[jj-kit#161]: https://github.com/jjloneman/jj-kit/issues/161
