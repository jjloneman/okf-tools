---
type: Decision
title: "How okf-tools scans its own security"
description: "OpenSSF Scorecard runs through jj-kit's reusable Scorecard workflow, which `scorecard.yml` calls by a SHA pin on pushes to `main` and weekly, publishing its score for a shields.io badge in the README, and CodeQL runs through GitHub's default setup with no workflow file; neither is a required check, and the failing Scorecard checks are fixed in issues of their own or accepted, never traded for a score; a root `SECURITY.md` sends vulnerability reports to GitHub's private vulnerability reporting, turned on for the repo."
tags:
  - ci
  - code-scanning
  - github-actions
  - jj-kit
  - permissions
  - readme
  - rulesets
  - scorecard
  - security
  - security-policy
sources:
  - id: codeql-default-setup
    resource: https://docs.github.com/en/code-security/code-scanning/enabling-code-scanning/configuring-default-setup-for-code-scanning
    title: GitHub Docs, configuring default setup for code scanning
  - id: jj-kit-scorecard
    resource: https://github.com/jjloneman/jj-kit/blob/d1066d7f9cbe06b0eacd9bebcee9fed941403251/.github/workflows/scorecard.yml
    title: jj-kit, the reusable Scorecard workflow at scorecard@0.1.0
  - id: jj-kit-security-scanning
    resource: https://github.com/jjloneman/jj-kit/blob/e9513b4d8357c31060cd3f11f57d6ee85e2fa438/docs/decisions/security-scanning.md
    title: jj-kit, how jj-kit scans its own security
  - id: private-vulnerability-reporting
    resource: https://docs.github.com/en/code-security/security-advisories/working-with-repository-security-advisories/configuring-private-vulnerability-reporting-for-a-repository
    title: GitHub Docs, configuring private vulnerability reporting for a repository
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
    title: .github/workflows/scorecard.yml, the caller of jj-kit's Scorecard workflow
  - id: security-md
    resource: ../../SECURITY.md
    title: SECURITY.md, the security policy
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2027-01-02T11:08:07Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-12T19:48:35Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T07:16:49Z" }
  - { by: "human:jjloneman", at: "2026-12-15T19:00:37Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
  - { by: "human:jjloneman", at: "2026-12-28T00:25:25Z" }
  - { by: "human:jjloneman", at: "2026-12-28T16:37:44Z" }
  - { by: "human:jjloneman", at: "2027-01-02T11:22:44Z" }
---

# How okf-tools scans its own security

- okf-tools is built around supply-chain practices, such as SHA-pinned actions, `permissions: {}` with per-job grants, a ruleset on `main` and npm provenance, but nothing outside the repo graded them.
- Nothing analyzed the TypeScript or the workflows for vulnerable code either.
- The owner asked for both in [#336], as jj-kit adopted them first[^jj-kit-security-scanning].

## Decision

As of 2026-12-11, from `SECURITY.md`[^security-md], the README and the repository's settings, of 2026-12-12 for Scorecard's published result, and of 2026-12-15 for `scorecard.yml`[^scorecard-workflow] and the workflow it calls.

### OpenSSF Scorecard

- **`scorecard.yml` calls jj-kit's reusable Scorecard workflow**[^jj-kit-scorecard], `scorecard@0.1.0`, whose job runs `ossf/scorecard-action`, adapted from the action's `examples/scorecard.yml`[^scorecard-action]. Until [#443], this repo ran a copy of its own.
  - The caller runs on `push` to `main` and a weekly `schedule`, the triggers the action supports, so it never runs on a PR.
  - It keeps the example's `branch_protection_rule` trigger too, which GitHub documents for classic branch protection rules; whether a change to the ruleset on `main` fires it is unchecked, so the weekly run is what keeps Branch-Protection current.
  - Its one job grants `id-token: write`, to sign the results it publishes, and `security-events: write`, to upload its SARIF to the Security tab, under a top-level `permissions: {}`, since a called workflow can only lower its caller's permissions.
  - The called workflow keeps the example's `cache-mode: none`, a `concurrency` group that cancels an older run on the same ref, and its `always()` upload steps, so a rejected publish still uploads the results.
    - Its group is `scorecard-${{ github.ref }}`, and the caller sets none, since a caller in the same group would be cancelled by the run it calls.
    - A cancelled run's code-scanning upload then fails on a missing `results.sarif`, and its artifact upload only warns, which is noise only.
  - jj-kit's first run on `main`, on 2026-12-11, published with `branch_protection_rule: {}` and `cache-mode: none`, so the publish API accepts both.
  - **Rejected: keeping this repo's own copy**, which takes each fix and each action bump once more here, when a pin bump brings both.
- **The call is pinned by full commit SHA with its tag in a comment**, as every okf-tools pin is (see [How okf-tools pins its actions]); the called workflow's own actions are exact tags, which jj-kit's `actions.lock` pins for every caller, as that workflow says[^jj-kit-scorecard].
  - okf-tools is the first repo outside jj-kit to call it, and a run here uses that lockfile: [the first run on `main`](https://github.com/jjloneman/okf-tools/actions/runs/49476289982), on 2026-12-15, logged "Using locked action versions from the workflow's lockfile" and each action's commit ([#443]).
  - **The action's Docker image is pinned by tag, not digest:** its `action.yaml` names `docker://ghcr.io/ossf/scorecard-action:v2.6.0`, so neither the SHA nor the lockfile pins the image it runs.
    - It runs with `id-token: write` and `security-events: write`, accepted since that token can't publish to npm, where only `release.yml` is the trusted publisher, and the job has no `contents` write; the risk left is a forged Scorecard result or a false Security tab entry.
- **The called workflow publishes its results** (`publish_results: true`), which the badge needs, with `fail_on_publish_error: true`, so a rejected publish fails the run instead of only warning; a network error or a 5xx still only warns[^scorecard-action].
  - The publish API rejects results from a workflow that breaks its rules: no top-level `env`, `defaults` or write permission, no `run` step, and only checkout, upload-artifact, codeql-action's `upload-sarif`, scorecard-action and harden-runner in the job, so it can't be a `ci.yml` job[^scorecard-action].
    - It checks the workflow file that holds the job, jj-kit's, not the caller[^scorecard-verifier].
  - **Rejected: `publish_results: false`**, which keeps the Security tab's findings but loses the badge and the public result.
  - **Rejected: a `workflow_dispatch` trigger** for a run on demand, which the action marks experimental; the push of a merge to `main` starts a run anyway.
- **The README shows its score** through shields.io's `ossf-scorecard` route, in the badge row jj-kit's `jj-kit-readme-badges` writes (see [How okf-tools takes its tooling from jj-kit](shared-tooling.md)), linking to Scorecard's viewer.
  - It has no logo, since Simple Icons has none for OpenSSF.
  - It reads "invalid repo path" until the first run on `main` publishes.
  - **Rejected: `api.scorecard.dev`'s own badge**, the action's README snippet, which shows the same score in a look unlike the rest of the row, all shields.io.
- **Rejected: Scorecard as a `ci.yml` job**, which the publish rules forbid, as above.

### CodeQL

- **CodeQL runs through GitHub's default setup**, a repository setting with no workflow file, on PRs, pushes to `main` and weekly[^codeql-default-setup].
  - It was turned on 2026-12-11 through `code-scanning/default-setup`, by an agent at the owner's request, with the default query suite; the owner wants it on every public repo of theirs.
  - It covers the `actions` and `javascript-typescript` languages; its first run found nothing in the workflows and two alerts in the TypeScript, which [#340] takes on.
  - It fills Scorecard's `SAST` check, which counts the code-scanning app's checks on the merged PRs among the last 30 commits on `main`, so it reaches 10 only once those PRs all ran it; the Scorecard job's own `upload-sarif` doesn't count[^scorecard-source].
  - **Rejected: CodeQL advanced setup**, a `codeql.yml`, which is more to pin and maintain for the same two languages.

### Security policy

- **A root `SECURITY.md` names GitHub's private vulnerability reporting form as the one channel**[^security-md], ported from jj-kit's[^jj-kit-security-scanning].
  - It covers the npm package (the CLI, the library exports and what `okf init` writes, the merge driver and the hook included), the reusable `okf-check.yml`, `okf-sign-off.yml` and, as of 2026-12-15 ([#208]), `okf-dashboard.yml` workflows, and how the package is built and released.
  - It supports only the latest release, since a solo maintainer doesn't backport fixes, and the reusable workflows at that release's commit, with the same release's package; it names no version, so it never goes stale.
  - It promises an acknowledgement within 14 days and a fix or a plan within 90, best effort, which a solo maintainer can keep, as jj-kit's does.
  - A reporter without a GitHub account opens a public issue asking for a private contact, with no details.
  - The README's Security section links it.
- **Private vulnerability reporting is a repository setting**[^private-vulnerability-reporting]: it was turned on 2026-12-11 through `private-vulnerability-reporting`, by an agent at the owner's request, before `SECURITY.md` merged, so the form it links works from the start.
  - `gh api repos/jjloneman/okf-tools/private-vulnerability-reporting` reads `{"enabled":true}`, and a `DELETE` on the same endpoint turns it off.
  - What a reporter sees at the form can't be checked signed out, since the link redirects to GitHub's login, so it's unchecked.
- **Scorecard's Security-Policy check reads `SECURITY.md`, `.github/SECURITY.md` or `docs/SECURITY.md` in the repo**, and only with none falls back to the owner's `.github` repo[^scorecard-source].
  - It scores 6 for a link or an email, 3 for more text than the links take, and 1 for more than one number of up to four digits or the words disclosure or vulnerability; `SECURITY.md` earns all three, and scored 10 in the run at `1eb9b7f`, as jj-kit's policy of the same shape did on 2026-12-11.
- **Rejected: an email address**, which publishes a personal address to spam and keeps reports out of GitHub's advisory workflow; the form's link earns the same points.
- **Rejected: a policy in a `.github` profile repo**, which would cover the owner's other repos too, a separate decision; Scorecard reads the repo's own file first, and `jjloneman/.github` doesn't exist.
- **Rejected: a record of its own**: the owner picked this section at [#339]'s plan gate, as jj-kit's record holds its policy, so the topic stays in one record.
- **Rejected: the owner turning the setting on in Settings**, as jj-kit left it; jj-kit's was still off on 2026-12-11, so its policy's form wasn't offered.

### Not a required check

- **`🛡️ Scorecard / 🛡️ Scorecard`, the caller's job and the called one, isn't a required check**: it never runs on a PR, so every PR would wait on it forever, as `spec-watch.yml`'s job would.
- **Neither is CodeQL's**: the ruleset has no bypass actors, so a CodeQL outage would block every PR; a code-scanning merge rule is a separate decision.
- A CodeQL alert on a PR's diff may open a review thread, which the ruleset's rule that every thread be resolved then holds until it's resolved or dismissed (unchecked).

### The Scorecard checks

- **Estimated before the first run**, from jj-kit's first published result, taken on 2026-12-11 by the same Scorecard v5.7.0, and from that version's source where okf-tools differs[^scorecard-source][^scorecard-checks].
- **The Published column is the result of the run at `56a676c`**, published at 2026-12-12T08:52:20Z and read from `api.scorecard.dev` on 2026-12-12; Scorecard had first run at `a512670`, and the API keeps only the latest result.
  - Security-Policy, SAST and Token-Permissions changed since the run at `4e12c14`, read on 2026-12-11, which gave them 0, 2 and 0.

| Check                  | jj-kit | Estimate  | Published | Pick                                                                                |
| ---------------------- | ------ | --------- | --------- | ----------------------------------------------------------------------------------- |
| Binary-Artifacts       | 10     | 10        | 10        | —                                                                                   |
| Branch-Protection      | 3      | 3         | 3         | accept: the ruleset asks for no approvals, since a solo owner can't approve own PRs |
| CI-Tests               | 10     | 10        | 10        | —                                                                                   |
| CII-Best-Practices     | 0      | 0         | 0         | leave: a bestpractices.dev self-assessment is the owner's call                      |
| Code-Review            | 0      | 0         | 0         | accept: a solo maintainer                                                           |
| Contributors           | 0      | 0         | 0         | accept                                                                              |
| Dangerous-Workflow     | 10     | 10        | 10        | —                                                                                   |
| Dependency-Update-Tool | 0      | 0         | 0         | likely fixed by `renovate.json5` ([#68]), as of 2026-12-28; not scored yet          |
| Fuzzing                | 0      | 10        | 10        | — (the `fast-check` property tests count)                                           |
| License                | 10     | 10        | 10        | —                                                                                   |
| Maintained             | 0      | 0         | 0         | leave: the repo is under 90 days old until 2027-02-02                               |
| Packaging              | -1     | -1        | -1        | leave: publishing runs inside jj-kit's `version-or-release` action                  |
| Pinned-Dependencies    | 0      | 9         | 9         | accept: as of 2026-12-27, the reusable workflows' `npm install`s, each versioned    |
| SAST                   | 0      | 0, rising | 5         | fixed by CodeQL default setup, rising as PRs run it                                 |
| Security-Policy        | 0      | 0         | 10        | fixed by `SECURITY.md` ([#339])                                                     |
| Signed-Releases        | -1     | -1        | -1        | leave: the provenance is on npm, not the GitHub releases                            |
| Token-Permissions      | 10     | 0         | 10        | fixed by [#338]                                                                     |
| Vulnerabilities        | 10     | 0, likely | 10        | — (the Dependabot alerts [#341] fixed didn't count)                                 |

- **Token-Permissions scored 0 before [#338]** because `okf-check.yml` declared no workflow-wide `permissions` and its comments job declared none, which Scorecard scores 0 for the whole repo[^scorecard-source]; `okf-sign-off.yml`'s missing top-level block cost 0.5 more.
  - As of [#338], on 2026-12-12, both declare `permissions: {}` at the top, and the comments job declares `contents: read`, `pull-requests: write` and `statuses: write`, so every caller grants them (see [How okf-check.yml shows drafts on a pull request]).
  - It scored 10 in the first run after [#338], at `1eb9b7f`, published at 2026-12-12T04:25:29Z, as expected, since Scorecard v5.7.0 charges a job-level write nothing once its workflow declares a top-level block, as all nine here do.
  - The job-level writes it warns on, as of the run at `56a676c`, keep their Security tab warnings, at no cost: `statuses: write` in `ci.yml`, `okf-check.yml`'s comments job, `okf-sign-off.yml` and `sign-off.yml`, and `contents: write` in `release.yml`.
- **Vulnerabilities scored 10, not the estimated 0**: the run at `4e12c14` found "0 existing vulnerabilities" while 22 Dependabot alerts were open on `main`, all in development dependencies; why the two differ is unchecked. [#341] fixed the alerts anyway.
- **The published score is 6.1 out of 10**, the same at `1eb9b7f` and `56a676c`, up from 5.3 at `5701945` and 3.8 at `4e12c14`.
  - Scorecard's risk weights over the Published column give 6.1 too; the run at `4e12c14` published 3.8 where the same weights over its column gave about 4.6, and why the two differed is unchecked.
  - SAST and Maintained raise it more as they clear.
- Scorecard's SARIF opens Security tab alerts for its failing checks, as jj-kit's run left 21 open across eight checks on 2026-12-11; they're left, or dismissed as "won't fix" with a link to this record.

## Why

- Scorecard grades the practices okf-tools is built around, for free, with no account or token, and its badge shows that work to a reader of the README.
- CodeQL analyzes the code and the workflows, which Scorecard doesn't, and is what Scorecard's `SAST` check looks for.
- Default setup needs no file to pin or maintain.
- A public package a solo maintainer keeps needs a private way in for a vulnerability report, and GitHub's form keeps the report, the fix and the advisory in one place.
- The checks a solo maintainer can't pass, such as Code-Review, stay failing rather than being gamed. Dependency-Update-Tool failed until [#68] for the same reason: no Renovate config was added only for the detector, and the one there now holds rules this repo needs. Scorecard v5.7.0 looks for a file of that name, `renovate.json5`, whether or not Renovate runs[^scorecard-source].
- At the plan gate, the owner picked fixing none of the failing checks in [#336]: Token-Permissions needs the reusable workflows another change was editing, and Security-Policy is a policy and a setting of its own.

## Consequences

- A rejected publish fails the run on `main`, and fixing it takes a PR; the badge reads "invalid repo path" meanwhile.
- When a later run's per-check scores differ from the table, update this record.
- A report reaches the owner only while private vulnerability reporting stays on; turning it off leaves `SECURITY.md` pointing at a form reporters aren't offered.
- A change to the Scorecard job is made in jj-kit and arrives by a pin bump, from Renovate ([#68]), which has covered this repo since 2026-12-31; the job there must keep within the publish rules, or the badge stops updating.

## Links

- [#208], which adds the reusable `okf-dashboard.yml` workflow.
- [#336], which adds Scorecard and CodeQL.
- [#338], which declares top-level permissions in the reusable workflows, and the comments job's own, as the owner chose on 2026-12-12.
- [#339], which adds the security policy, `SECURITY.md`, and turns on private vulnerability reporting.
- [#340], which fixes what CodeQL's first run found.
- [#341], which fixed the open Dependabot alerts.
- [#443], which replaced this repo's copy of the Scorecard workflow with a call of jj-kit's, and records its first run.
- [#329], which dropped `contents: write` from the comments job's permissions, unblocking [#338].
- [#68], which adds Renovate, and the `renovate.json5` Dependency-Update-Tool looks for.

[^codeql-default-setup]: GitHub's default setup picks the languages and runs on pushes, PRs and a weekly schedule, with no workflow file in the repo.

[^jj-kit-scorecard]: The reusable workflow's job, its permissions, `concurrency` group, steps and publish inputs, and its header on what `actions.lock` pins, read 2026-12-15 at `scorecard@0.1.0`'s commit.

[^jj-kit-security-scanning]: jj-kit's record of the same decision, its Security policy section included, read 2026-12-11.

[^private-vulnerability-reporting]: An admin turns it on per repository, in Settings or through the REST API, and a reporter then reaches the form from the repo's Security tab.

[^scorecard-action]: The action's README lists `push` and `schedule` on the default branch as supported triggers, and its Workflow Restrictions and When publishing fails sections give the publish rules.

[^scorecard-checks]: Each check's docs say what it looks for and how it scores; read 2026-12-11.

[^scorecard-source]: Read at tag `v5.7.0` on 2026-12-11: `checks/evaluation/permissions.go`, `checks/raw/shell_download_validate.go`, `checks/raw/fuzzing.go`, `checks/raw/sast.go`, `checks/raw/security_policy.go`, `checks/evaluation/security_policy.go`, and `probes/securityPolicyContainsText/impl.go` and `probes/securityPolicyContainsVulnerabilityDisclosure/impl.go`; and `checks/raw/dependency_update_tool.go`, read on 2026-12-28.

[^scorecard-verifier]: Read at commit `0e16c86` on 2026-12-11: `imposterCommitError`, "does not belong to", is the only check it runs on a SHA. `getAndVerifyWorkflowContent`, in `post_results.go` beside it, fetches the workflow file the signing certificate names, "(possibly)" a reusable one, as jj-kit read on 2026-12-13 at commit `6cbe75a`.

[^scorecard-workflow]: The caller's triggers, the permissions it grants and its pin.

[^security-md]: What the policy covers, the supported versions, the channel and the response times.

[#68]: https://github.com/jjloneman/okf-tools/issues/68
[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#329]: https://github.com/jjloneman/okf-tools/issues/329
[#336]: https://github.com/jjloneman/okf-tools/issues/336
[#338]: https://github.com/jjloneman/okf-tools/issues/338
[#339]: https://github.com/jjloneman/okf-tools/issues/339
[#340]: https://github.com/jjloneman/okf-tools/issues/340
[#341]: https://github.com/jjloneman/okf-tools/issues/341
[#443]: https://github.com/jjloneman/okf-tools/issues/443
[How okf-check.yml shows drafts on a pull request]: review-comments.md
[How okf-tools pins its actions]: action-pins.md
