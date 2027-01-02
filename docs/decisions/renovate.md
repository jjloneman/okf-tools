---
type: Decision
title: "How Renovate updates okf-tools"
description: "The owner's central Renovate runner updates okf-tools and merges its passing patch and minor updates by itself, and renovate.json5 holds only what this repo needs beyond its defaults: runtime dependencies, Prettier and the reusable workflows each get PRs apart from the weekly one, and the versions that follow something else move by hand."
tags:
  - auto-merge
  - changesets
  - ci
  - dependency-updates
  - github-actions
  - jj-kit
  - pull-requests
sources:
  - id: ci-workflow
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, the CI workflow
  - id: dashboard-workflow
    resource: ../../.github/workflows/dashboard.yml
    title: .github/workflows/dashboard.yml, this repo's own dashboard
  - id: okf-dashboard-workflow
    resource: ../../.github/workflows/okf-dashboard.yml
    title: .github/workflows/okf-dashboard.yml, the reusable dashboard workflow
  - id: okf-sign-off-workflow
    resource: ../../.github/workflows/okf-sign-off.yml
    title: .github/workflows/okf-sign-off.yml, the reusable sign-off workflow
  - id: owner-approval-workflow
    resource: ../../.github/workflows/owner-approval.yml
    title: .github/workflows/owner-approval.yml, the version PR's approval check
  - id: pnpm-workspace
    resource: ../../pnpm-workspace.yaml
    title: pnpm-workspace.yaml, the install settings
  - id: release-workflow
    resource: ../../.github/workflows/release.yml
    title: .github/workflows/release.yml, the release workflow
  - id: renovate-config
    resource: ../../renovate.json5
    title: renovate.json5, okf-tools' own Renovate rules
  - id: require-changeset
    resource: https://github.com/jjloneman/jj-kit/blob/d1066d7f9cbe06b0eacd9bebcee9fed941403251/actions/require-changeset/src/ships.ts
    title: jj-kit, what require-changeset counts as shipping
  - id: sign-off-workflow
    resource: ../../.github/workflows/sign-off.yml
    title: .github/workflows/sign-off.yml, this repo's own sign-off
  - id: spec-watch-workflow
    resource: ../../.github/workflows/spec-watch.yml
    title: .github/workflows/spec-watch.yml, the daily spec check
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2027-01-02T11:08:07Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-28T16:37:44Z" }
  - { by: "human:jjloneman", at: "2027-01-01T06:09:21Z" }
  - { by: "human:jjloneman", at: "2027-01-02T11:22:44Z" }
---

# How Renovate updates okf-tools

Until [#68], nothing moved this repo's dependencies or action pins but a person. The owner runs Renovate for all their repos from one central runner, whose defaults set the weekly schedule, the 7-day wait, the commit messages, and one weekly PR each for `package.json`, the actions and jj-kit.

## Decision

As of 2026-12-28, from `renovate.json5`[^renovate-config], and a dry run of it on this repo with Renovate 45.44.5, the runner's version:

- **okf-tools has a config of its own, but no Renovate workflow and no secret.** The config holds only what differs from the runner's defaults, as the owner chose on [#68].
- **No update is held back from merging by itself**, as the owner decided on 2026-12-31 ([#580]). As of 2027-01-02, from the runner's defaults:
  - a patch or minor PR merges by itself once its checks pass, from Monday to Saturday, New York time. No Renovate PR has merged here yet, so this is read from the settings and Renovate's code, not seen;
  - a PR with a failing check waits for a person, and so does a major;
  - a group merges only when every update in it may. jj-kit's packages and actions are one group, majors included, so its PR also waits when it holds a major;
  - Renovate never merges a branch someone else pushed to, so whoever pushes a changeset merges the PR too;
  - a step no check enforces, such as moving Prettier's three packages or adding the reusable workflows' changeset, both below, comes after the merge, and costs little when it's late or skipped. The one exception is reading the release notes of the actions the reusable workflows run, which comes before it, as below.
  - **Rejected:** holding the reusable workflows' PR, which leaves the owner to merge it by hand every time. Without its changeset the update is only late. Merging with its release notes unread is a risk of its own, given below.
  - **Rejected:** a check that asks for that changeset, which would fail the PR every time.
- **Runtime dependencies get a weekly PR of their own.** They ship, so `🦋 Changeset` fails their PR until someone adds a changeset, while a PR of dev dependencies passes with none[^require-changeset].
  - **Rejected:** the runner's one group for all of `package.json`. One runtime bump in it would make the whole weekly PR wait for a changeset pushed by hand.
  - **Rejected:** having Renovate write the changeset, as it does in jj-kit. The script that writes it is in jj-kit's own checkout and isn't published, so no other repo can run it.
- **Prettier gets a PR of its own, and the three packages it bundles to measure a line never move alone:** `emoji-regex`, `get-east-asian-width` and `narrow-emojis` stay at the versions Prettier bundles (see [How okf-verify writes and commits records](writes.md)).
  - Prettier 3.10.3 bundles `emoji-regex` 11.0.0 and `get-east-asian-width` 1.7.0, read from its `package.json` on 2026-12-28, so both move by hand, with a `patch` changeset, in a PR of their own after Prettier's merges.
  - Nothing stops Prettier's PR from merging without them: on 2027-01-02, Prettier 3.10.3 with the three left where they were passed this repo's format check, lint, type check, package check and whole test suite. Until they move, okf-tools may wrap a sign-off where Prettier doesn't.
  - **Rejected:** one group of Prettier and the three. Renovate would take each one's newest release, not the one Prettier bundles.
- **The reusable workflows' patch and minor action updates get a PR of their own**, apart from this repo's own workflows. No PR check runs `okf-dashboard.yml`[^okf-dashboard-workflow] or `okf-sign-off.yml`[^okf-sign-off-workflow], and callers get a change only with a release, so its PR note asks for a read of the release notes before it merges, and for a `patch` changeset in a PR of its own after the merge. Without the changeset, callers get the update only when okf-tools next releases for another reason, and the changelog never lists it.
  - This repo runs both from `main` with the sign-off App's private key: `dashboard.yml`[^dashboard-workflow] on every push, so on the merge itself, and `sign-off.yml`[^sign-off-workflow] at the next sign-off. An update that merges by itself has run here with that key before a later read could stop it, so the release notes are read before the merge: the PR opens on a Sunday and can merge from Monday.
  - An action's major is one PR across every workflow that uses it, this repo's own included, with the same note when it changes a reusable one.
  - The `🦋 Changeset` check doesn't ask for that changeset, since it counts nothing under `.github/` as shipping for a package at the repo's root[^require-changeset].
  - The actions only `release.yml`[^release-workflow] and `owner-approval.yml`[^owner-approval-workflow] run aren't tried on a PR either. That risk is accepted: a bad one fails a run on `main` or on the version PR, and reaches no caller.
- **Versions that follow something else don't move on their own:**
  - `@types/node` stays on the `engines.node` floor's major. **Rejected:** `allowedVersions: "<23"`, a second place to edit when the floor moves;
  - TypeScript stays below 6.1, the top of typescript-eslint's peer range;
  - the `@typescript-eslint/utils` override follows jj-kit's ESLint config[^pnpm-workspace];
  - the Node major in the workflows moves by hand, since Renovate reads it in `owner-approval.yml`[^owner-approval-workflow] and `spec-watch.yml`[^spec-watch-workflow] but not in `ci.yml`'s matrix or the ruleset.
- **The pinned `npm` the reusable workflows install stays by hand.** **Rejected:** a custom manager for it, since its PR would pass every check without running one install.
- **`ci.yml` names the runner's App to `require-changeset`**, as `renovate-authors: jjloneman-renovate[bot]`[^ci-workflow]. The action's default is `renovate[bot]`, and with it a dev dependency bump fails for want of a changeset, as tried on 2026-12-28.
- **Packages only another dependency brings move with it, or by hand** when a Dependabot alert names one.
  - **Rejected for now:** Renovate's `lockFileMaintenance`, which rebuilds the whole lockfile in one PR that is hard to review.

## Why

- A weekly PR that passes merges with no one there; one that needs a commit first waits for a person.
- A version kept in step with another by hand would drift, or fail a check, if Renovate moved it alone. Where the other version moves by itself, as Prettier's does, it drifts until someone follows.

## Consequences

- A Renovate PR that moves a pin changes workflow files that records cite. As of 2027-01-01, `okf check` lists those records to verify again unless each pin only moved within its action's major version, or within its minor for a 0.x action, as jj-kit's are, and nothing else in the file changed ([#577]; see [How okf check judges whether a sign-off still holds](trust-rules.md)). Verify them after the merge, from `okf status` or the dashboard issue, since the PR may have merged before anyone read its comment. Never verify them on its PR: a sign-off commit on Renovate's branch fails `🦋 Changeset`, and Renovate stops updating and merging the branch.
- The runner has listed this repo since 2026-12-31, and opens new PRs on Sundays, New York time.
- What a person does before or after these PRs merge is in [docs/workflows.md](../workflows.md#️-renovate).

## Links

- [#68] — the issue that adds Renovate, where the owner chose a config here with no workflow or secrets.
- [#577] — `okf check` no longer listing a record when a cited workflow's pin moves within its major version.
- [#580] — what merges by itself, and the steps that moved to after the merge.

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^dashboard-workflow]: `.github/workflows/dashboard.yml`, which calls `okf-dashboard.yml` on each push to `main`.

[^okf-dashboard-workflow]: `.github/workflows/okf-dashboard.yml`, the reusable dashboard workflow.

[^okf-sign-off-workflow]: `.github/workflows/okf-sign-off.yml`, the reusable sign-off workflow.

[^owner-approval-workflow]: `.github/workflows/owner-approval.yml`, whose one job runs only on the version PR.

[^pnpm-workspace]: `pnpm-workspace.yaml`, whose comment on the override says what it follows.

[^release-workflow]: `.github/workflows/release.yml`, the release workflow.

[^renovate-config]: `renovate.json5`, okf-tools' own Renovate rules.

[^require-changeset]: jj-kit's `require-changeset` at the commit `ci.yml` pins. Run on 2026-12-28 over made-up Renovate branches: a dev dependency bump and an action bump passed with no changeset, and a runtime bump failed.

[^sign-off-workflow]: `.github/workflows/sign-off.yml`, which calls `okf-sign-off.yml` for each sign-off on a pull request.

[^spec-watch-workflow]: `.github/workflows/spec-watch.yml`, the daily spec check.

[#68]: https://github.com/jjloneman/okf-tools/issues/68
[#577]: https://github.com/jjloneman/okf-tools/issues/577
[#580]: https://github.com/jjloneman/okf-tools/issues/580
