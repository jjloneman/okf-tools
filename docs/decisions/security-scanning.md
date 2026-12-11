---
type: Decision
title: How okf-tools scans its own security
description: OpenSSF Scorecard runs in its own SHA-pinned `scorecard.yml` on pushes to `main` and weekly, publishing its score for a shields.io badge in the README, and CodeQL runs through GitHub's default setup with no workflow file; neither is a required check, and the failing Scorecard checks are fixed in issues of their own or accepted, never traded for a score.
tags:
  - ci
  - code-scanning
  - github-actions
  - permissions
  - readme
  - rulesets
  - scorecard
  - security
sources:
  - id: codeql-default-setup
    resource: https://docs.github.com/en/code-security/code-scanning/enabling-code-scanning/configuring-default-setup-for-code-scanning
    title: GitHub Docs, configuring default setup for code scanning
  - id: jj-kit-security-scanning
    resource: https://github.com/jjloneman/jj-kit/blob/4cee9d7ab2b2d9f515ddb20922a96d8d60aeabd8/docs/decisions/security-scanning.md
    title: jj-kit, how jj-kit scans its own security
  - id: scorecard-action
    resource: https://github.com/ossf/scorecard-action
    title: ossf/scorecard-action, README
  - id: scorecard-checks
    resource: https://github.com/ossf/scorecard/blob/main/docs/checks.md
    title: OpenSSF Scorecard, checks
  - id: scorecard-source
    resource: https://github.com/ossf/scorecard/tree/v5.7.0
    title: OpenSSF Scorecard v5.7.0, source
  - id: scorecard-verifier
    resource: https://github.com/ossf/scorecard-infra/blob/0e16c86/api/app/server/verify_workflow.go
    title: ossf/scorecard-infra, the publish API's workflow verifier
  - id: scorecard-workflow
    resource: ../../.github/workflows/scorecard.yml
    title: .github/workflows/scorecard.yml, the Scorecard workflow
status: stable
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T18:07:47Z }
verified: { by: human:jjloneman, at: 2026-12-11T18:15:00Z }
---

# How okf-tools scans its own security

- okf-tools is built around supply-chain practices, such as SHA-pinned actions, `permissions: {}` with per-job grants, a ruleset on `main` and npm provenance, but nothing outside the repo graded them.
- Nothing analyzed the TypeScript or the workflows for vulnerable code either.
- The owner asked for both in [#336], as jj-kit adopted them first[^jj-kit-security-scanning].

## Decision

As of 2026-12-11, from `scorecard.yml`[^scorecard-workflow], the README and the repository's settings that day.

### OpenSSF Scorecard

- **`ossf/scorecard-action` runs in a workflow of its own, `scorecard.yml`**, adapted from the action's `examples/scorecard.yml`[^scorecard-action] as jj-kit adapted it.
  - It runs on `push` to `main` and a weekly `schedule`, the triggers the action supports, so it never runs on a PR.
  - It keeps the example's `branch_protection_rule` trigger too, which GitHub documents for classic branch protection rules; whether a change to the ruleset on `main` fires it is unchecked, so the weekly run is what keeps Branch-Protection current.
  - Its one job, `🛡️ Scorecard`, holds `id-token: write`, to sign the results it publishes, and `security-events: write`, to upload its SARIF to the Security tab, under a top-level `permissions: {}`.
  - It keeps the example's `cache-mode: none`, its `concurrency` group that cancels an older run on the same ref, and its `always()` upload steps, so a rejected publish still uploads the results.
    - A cancelled run's code-scanning upload then fails on a missing `results.sarif`, and its artifact upload only warns, which is noise only.
  - jj-kit's first run on `main`, on 2026-12-11, published with `branch_protection_rule: {}` and `cache-mode: none`, so the publish API accepts both.
- **Its actions are pinned by full commit SHA with the tag in a comment**, as every okf-tools workflow's are (see [How okf-tools pins its actions]), where jj-kit pins its own by workflow lockfile.
  - The publish API's verifier fails a SHA pin whose commit doesn't belong to the action's repository[^scorecard-verifier]; it doesn't check the SHA against the tag in the comment, which okf-tools checks when it pins (see [How okf-tools pins its actions]).
  - **The action's Docker image is pinned by tag, not digest:** its `action.yaml` names `docker://ghcr.io/ossf/scorecard-action:v2.6.0`, so the SHA pins the action's code but not the image it runs.
    - It runs with `id-token: write` and `security-events: write`, accepted since that token can't publish to npm, where only `release.yml` is the trusted publisher, and the job has no `contents` write; the risk left is a forged Scorecard result or a false Security tab entry.
- **It publishes its results** (`publish_results: true`), which the badge needs, with `fail_on_publish_error: true`, so a rejected publish fails the run instead of only warning; a network error or a 5xx still only warns[^scorecard-action].
  - The publish API rejects results from a workflow that breaks its rules: no top-level `env`, `defaults` or write permission, no `run` step, and only checkout, upload-artifact, codeql-action's `upload-sarif`, scorecard-action and harden-runner in the job, so it can't be a `ci.yml` job[^scorecard-action].
  - **Rejected: `publish_results: false`**, which keeps the Security tab's findings but loses the badge and the public result.
  - **Rejected: a `workflow_dispatch` trigger** for a run on demand, which the action marks experimental; the push of a merge to `main` starts a run anyway.
- **The README shows its score** through shields.io's `ossf-scorecard` route, after the coverage badge, linking to Scorecard's viewer.
  - It has no logo, since Simple Icons has none for OpenSSF.
  - It reads "invalid repo path" until the first run on `main` publishes.
  - **Rejected: `api.scorecard.dev`'s own badge**, the action's README snippet, which shows the same score in a look unlike the rest of the row, all shields.io.
- **Rejected: Scorecard as a `ci.yml` job**, which the publish rules forbid, as above.

### CodeQL

- **CodeQL runs through GitHub's default setup**, a repository setting with no workflow file, on PRs, pushes to `main` and weekly[^codeql-default-setup].
  - It was turned on 2026-12-11 through `code-scanning/default-setup`, by an agent at the owner's request, with the default query suite; the owner wants it on every public repo of theirs.
  - It covers the `actions` and `javascript-typescript` languages; its first run found nothing in the workflows and two alerts in the TypeScript, which [#340] takes on.
  - It fills Scorecard's `SAST` check, which counts the code-scanning app's checks on the merged PRs among the last 30 commits on `main`, so it reaches 10 only once those PRs all ran it; `scorecard.yml`'s own `upload-sarif` doesn't count[^scorecard-source].
  - **Rejected: CodeQL advanced setup**, a `codeql.yml`, which is more to pin and maintain for the same two languages.

### Not a required check

- **`🛡️ Scorecard` isn't a required check**: it never runs on a PR, so every PR would wait on it forever, as `spec-watch.yml`'s job would.
- **Neither is CodeQL's**: the ruleset has no bypass actors, so a CodeQL outage would block every PR; a code-scanning merge rule is a separate decision.
- A CodeQL alert on a PR's diff may open a review thread, which the ruleset's rule that every thread be resolved then holds until it's resolved or dismissed (unchecked).

### The Scorecard checks

- **Estimated before the first run**, from jj-kit's first published result, taken on 2026-12-11 by the same Scorecard v5.7.0, and from that version's source where okf-tools differs[^scorecard-source][^scorecard-checks]:

| Check                  | jj-kit | okf-tools | Pick                                                                                |
| ---------------------- | ------ | --------- | ----------------------------------------------------------------------------------- |
| Binary-Artifacts       | 10     | 10        | —                                                                                   |
| Branch-Protection      | 3      | 3         | accept: the ruleset asks for no approvals, since a solo owner can't approve own PRs |
| CI-Tests               | 10     | 10        | —                                                                                   |
| CII-Best-Practices     | 0      | 0         | leave: a bestpractices.dev self-assessment is the owner's call                      |
| Code-Review            | 0      | 0         | accept: a solo maintainer                                                           |
| Contributors           | 0      | 0         | accept                                                                              |
| Dangerous-Workflow     | 10     | 10        | —                                                                                   |
| Dependency-Update-Tool | 0      | 0         | leave: Renovate runs from a central runner, which the check can't see ([#68])       |
| Fuzzing                | 0      | 10        | — (the `fast-check` property tests count)                                           |
| License                | 10     | 10        | —                                                                                   |
| Maintained             | 0      | 0         | leave: the repo is under 90 days old until 2027-02-02                               |
| Packaging              | -1     | -1        | leave: publishing runs inside jj-kit's `version-or-release` action                  |
| Pinned-Dependencies    | 0      | 9         | accept: only `okf-sign-off.yml`'s `npm install` counts, an exact version it audits  |
| SAST                   | 0      | 0, rising | fixed by CodeQL default setup                                                       |
| Security-Policy        | 0      | 0         | fix: [#339]                                                                         |
| Signed-Releases        | -1     | -1        | leave: the provenance is on npm, not the GitHub releases                            |
| Token-Permissions      | 10     | 0         | fix: [#338]                                                                         |
| Vulnerabilities        | 10     | 0, likely | fix: [#341]                                                                         |

- **Token-Permissions scores 0** because `okf-check.yml` declares no workflow-wide `permissions` and its comments job declares none, which Scorecard scores 0 for the whole repo[^scorecard-source].
  - That's on purpose: the job takes the calling job's permissions (see [How okf-check.yml shows drafts on a pull request]), which as of [#329] are `contents: read`, `pull-requests: write` and `statuses: write`, no longer `contents: write`. That unblocks [#338], but doesn't settle it: declaring the two write scopes in the workflow would make every caller grant them, even one without `review-comments`, so [#338] picks between that and a separate reusable workflow for the comment.
- **Vulnerabilities likely scores 0**: it reads the lockfile through OSV, and 22 Dependabot alerts were open on `main` on 2026-12-11, all in development dependencies, where jj-kit had none; [#341] fixes them.
- **The first score should be about 3.7 out of 10**, by Scorecard's risk weights, which reproduce jj-kit's 4.3 from its rows; about 4.5 once [#341] lands, 5.3 with [#338] too, and higher as SAST, Security-Policy and Maintained clear.
- Scorecard's SARIF opens Security tab alerts for its failing checks, as jj-kit's run left 21 open across eight checks on 2026-12-11; they're left, or dismissed as "won't fix" with a link to this record.

## Why

- Scorecard grades the practices okf-tools is built around, for free, with no account or token, and its badge shows that work to a reader of the README.
- CodeQL analyzes the code and the workflows, which Scorecard doesn't, and is what Scorecard's `SAST` check looks for.
- Default setup needs no file to pin or maintain.
- The checks a solo maintainer can't pass, such as Code-Review, stay failing rather than being gamed, and so does Dependency-Update-Tool, rather than adding a Renovate config only for the detector.
- At the plan gate, the owner picked fixing none of the failing checks in [#336]: Token-Permissions needs the reusable workflows another change was editing, and Security-Policy is a policy and a setting of its own.

## Consequences

- A rejected publish fails the run on `main`, and fixing it takes a PR; the badge reads "invalid repo path" meanwhile.
- After the first run, compare its per-check scores with the table, and update this record where they differ.
- A job added to `scorecard.yml` must keep within the publish rules, or the badge stops updating.

## Links

- [#336], which adds Scorecard and CodeQL.
- [#338], which declares top-level permissions in the reusable workflows.
- [#339], which adds the security policy.
- [#340], which fixes what CodeQL's first run found.
- [#341], which fixes the open Dependabot alerts.
- [#329], which dropped `contents: write` from the comments job's permissions, unblocking [#338].
- [#68], which adds Renovate.

[^codeql-default-setup]: GitHub's default setup picks the languages and runs on pushes, PRs and a weekly schedule, with no workflow file in the repo.

[^jj-kit-security-scanning]: jj-kit's record of the same decision, read 2026-12-11.

[^scorecard-action]: The action's README lists `push` and `schedule` on the default branch as supported triggers, and its Workflow Restrictions and When publishing fails sections give the publish rules.

[^scorecard-checks]: Each check's docs say what it looks for and how it scores; read 2026-12-11.

[^scorecard-source]: Read at tag `v5.7.0` on 2026-12-11: `checks/evaluation/permissions.go`, `checks/raw/shell_download_validate.go`, `checks/raw/fuzzing.go` and `checks/raw/sast.go`.

[^scorecard-verifier]: Read at commit `0e16c86` on 2026-12-11: `imposterCommitError`, "does not belong to", is the only check it runs on a SHA.

[^scorecard-workflow]: The workflow's triggers, permissions, pins and publish inputs.

[How okf-check.yml shows drafts on a pull request]: review-comments.md
[How okf-tools pins its actions]: action-pins.md
[#68]: https://github.com/jjloneman/okf-tools/issues/68
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#336]: https://github.com/jjloneman/okf-tools/issues/336
[#338]: https://github.com/jjloneman/okf-tools/issues/338
[#339]: https://github.com/jjloneman/okf-tools/issues/339
[#340]: https://github.com/jjloneman/okf-tools/issues/340
[#341]: https://github.com/jjloneman/okf-tools/issues/341
