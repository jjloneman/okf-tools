---
type: Decision
title: "How okf-tools pins its actions"
description: "Every action and outside reusable workflow in every okf-tools workflow is pinned by full commit SHA with its tag in a comment, since okf-check.yml, okf-dashboard.yml and okf-sign-off.yml run in their callers' repos, where no lockfile of this repo applies; GitHub's workflow lockfile, which jj-kit adopted, was rejected, since its tool rewrites those SHA pins to tags."
tags:
  - ci
  - github-actions
  - jj-kit
  - pinning
  - rulesets
sources:
  - id: ci-workflow
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, the CI workflow
  - id: github-workflow-lockfiles
    resource: https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles
    title: GitHub Docs, workflow dependency lockfiles
  - id: jj-kit-action-pins
    resource: https://github.com/jjloneman/jj-kit/blob/90478f63c3309f8be8e9f3b1c6b8637c679b2368/docs/decisions/action-pins.md
    title: jj-kit, how the actions' own dependencies are pinned
  - id: okf-check-workflow
    resource: ../../.github/workflows/okf-check.yml
    title: .github/workflows/okf-check.yml, the reusable check workflow
  - id: okf-dashboard-workflow
    resource: ../../.github/workflows/okf-dashboard.yml
    title: .github/workflows/okf-dashboard.yml, the reusable dashboard workflow
  - id: okf-sign-off-workflow
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, the reusable sign-off workflow
  - id: pinned-uses
    resource: https://github.com/jjloneman/jj-kit/blob/57b7f6e61b54b2e6e5ebd257d3a51cf9b9955b10/packages/eslint-plugin/docs/rules/pinned-uses.md
    title: jj-kit, the jj-kit/pinned-uses rule
  - id: release-workflow
    resource: ../../.github/workflows/release.yml
    title: .github/workflows/release.yml, the release workflow
  - id: scorecard-workflow
    resource: ../../.github/workflows/scorecard.yml
    title: .github/workflows/scorecard.yml, the caller of jj-kit's Scorecard workflow
  - id: spec-watch-workflow
    resource: ../../.github/workflows/spec-watch.yml
    title: .github/workflows/spec-watch.yml, the spec watch
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2027-01-02T11:08:07Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-15T00:16:23Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:24:21Z" }
  - { by: "human:jjloneman", at: "2026-12-28T16:37:44Z" }
  - { by: "human:jjloneman", at: "2027-01-02T11:22:44Z" }
---

# How okf-tools pins its actions

A tag in `uses:` is a git ref the action's owner can move, so every workflow pinned to it runs whatever it points at next. Until [#69], okf-tools pinned most actions to an exact tag, such as `actions/checkout@v7.0.1`, and only `okf-sign-off.yml`, whose job holds a GitHub App's key, by commit SHA. Adopting jj-kit's ESLint config turned on `jj-kit/pinned-uses`, which fails a tag pin[^pinned-uses], so every pin had to change one of two ways.

## Decision

As of 2026-12-10, from `ci.yml`[^ci-workflow], `release.yml`[^release-workflow], `okf-check.yml`[^okf-check-workflow], `okf-sign-off.yml`[^okf-sign-off-workflow] and `spec-watch.yml`[^spec-watch-workflow], and as of 2026-12-15 from `scorecard.yml`[^scorecard-workflow] and `okf-dashboard.yml`[^okf-dashboard-workflow]:

- **Every action is pinned by full commit SHA, with its tag in a comment on the same line:**
  - a third-party action as `@<sha> # vX.Y.Z`, the form `jj-kit/pinned-uses` reads and Renovate updates;
  - a jj-kit action as `@<sha> # <name>@<version>`, the form jj-kit's consumer guide gives and its Renovate preset updates.
    - `jj-kit/pinned-uses` reads that form too, as of `@jjloneman/jj-kit-eslint-plugin` 0.2.0[^pinned-uses]. Until 2026-12-10, its 0.1.0 accepted only `# vX.Y.Z`, so each kit pin had `# eslint-disable-next-line jj-kit/pinned-uses` on the line above; [#324] dropped them once [jj-kit#122] was fixed.
  - a jj-kit reusable workflow in the same form, `jjloneman/jj-kit/.github/workflows/<name>.yml@<sha> # <name>@<version>`, which `scorecard.yml` is the first to call ([#443]); the rule reads it as of `@jjloneman/jj-kit-eslint-plugin` 0.4.0[^pinned-uses].
    - The steps inside it aren't this repo's to pin: they're exact tags, which jj-kit's own lockfile pins for every caller, as the first run on `main` here, on 2026-12-15, logged (see [How okf-tools scans its own security](security-scanning.md)).
  - Each SHA is the commit its tag points to, peeled for an annotated tag, as `gh api repos/<owner>/<repo>/commits/<tag> -q .sha` prints it.
  - A local reusable workflow, `./.github/workflows/okf-check.yml`, stays a `./` path, which pins it to the running commit.
- **Rejected: GitHub's workflow lockfile**, `.github/workflows/actions.lock`, with a `🔒 Actions lockfile` check, as jj-kit adopted in [jj-kit#42][^jj-kit-action-pins]:
  - `okf-check.yml`, `okf-sign-off.yml` and, as of 2026-12-15 ([#208]), `okf-dashboard.yml` are reusable workflows other repos call, and a run reads the caller's repo; GitHub's docs say a caller's lockfile doesn't pin a reusable workflow[^github-workflow-lockfiles], so this repo's lockfile would protect none of their runs, and only a SHA pin in the workflow itself does (assumed from the docs, not checked against a live caller);
  - run on 2026-12-10, `gh actions-lock --migrate-local-actions` v0.5.1 rewrote `okf-sign-off.yml`'s two SHA pins to bare tags, so the lockfile and SHA pins in the reusable workflows can't both hold without fighting the tool on every regeneration, as jj-kit found for its own workflows[^jj-kit-action-pins];
  - it would add a required check, and so a change to `.github/rulesets/main.json` to reapply, and a pre-1.0 tool to every action bump.
- **Rejected: the lockfile for this repo's own workflows, with SHA pins kept in the reusable ones:** the tool scans every workflow under `.github/workflows/` and rewrites the SHA pins back each run.
- **Rejected: turning `jj-kit/pinned-uses` off for the workflows**, which drops its empty, alias and dot-segment checks too, and leaves a movable tag in the workflows other repos call.

## Why

- A SHA pin protects every repo that runs the workflow, this one and each caller, with no setting outside the file.
- One form for every workflow file in this repo is one rule to follow and check, where the old rule had a tag form and an exception.

## Consequences

- Each action bump edits the SHA and its comment together. Renovate ([#68]), with jj-kit's preset, has covered this repo since 2026-12-31.
- A wrong SHA fails only when its job runs, so a bump resolves each tag with `gh api` rather than copying a SHA.

## Links

- [#69] — the issue that moved this repo onto jj-kit and asked whether to pin by SHA or adopt the lockfile.
- [#68] — Renovate for this repo, which updates the pins.
- [#208] — the third reusable workflow, `okf-dashboard.yml`.
- [#324] — the jj-kit bump that dropped the `pinned-uses` disables above the kit pins.
- [#443] — the first call of a jj-kit reusable workflow.
- [jj-kit#42] — jj-kit's move to the workflow lockfile.
- [jj-kit#122] — `jj-kit/pinned-uses` accepting the kit's own `# <name>@<version>` pin comment.

[^pinned-uses]: jj-kit's `jj-kit/pinned-uses` rule, as of `@jjloneman/jj-kit-eslint-plugin` 0.5.0, passes a local path, an image pinned by tag and digest, or a full SHA with `# vX.Y.Z` on the same line, or `# <name>@<x.y.z>` for one of jj-kit's own actions or reusable workflows.

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^release-workflow]: `.github/workflows/release.yml`, the release workflow.

[^okf-check-workflow]: `.github/workflows/okf-check.yml`, the reusable check workflow.

[^okf-dashboard-workflow]: `.github/workflows/okf-dashboard.yml`, the reusable dashboard workflow.

[^okf-sign-off-workflow]: `.github/workflows/okf-sign-off.yml`, the reusable sign-off workflow.

[^scorecard-workflow]: `.github/workflows/scorecard.yml`, the caller of jj-kit's Scorecard workflow.

[^spec-watch-workflow]: `.github/workflows/spec-watch.yml`, the spec watch.

[^jj-kit-action-pins]: jj-kit's `action-pins.md` pins its `action.yml` files by SHA, since a consumer's lockfile can't reach them, and its own workflows by tag under the lockfile.

[^github-workflow-lockfiles]: GitHub's docs on workflow dependency lockfiles, which pin a repo's own workflows and the actions they use.

[#68]: https://github.com/jjloneman/okf-tools/issues/68
[#69]: https://github.com/jjloneman/okf-tools/issues/69
[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#324]: https://github.com/jjloneman/okf-tools/issues/324
[#443]: https://github.com/jjloneman/okf-tools/issues/443
[jj-kit#42]: https://github.com/jjloneman/jj-kit/issues/42
[jj-kit#122]: https://github.com/jjloneman/jj-kit/issues/122
