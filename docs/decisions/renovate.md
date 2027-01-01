---
type: Decision
title: "How Renovate updates okf-tools"
description: "The owner's central Renovate runner updates okf-tools, and renovate.json5 holds only what this repo needs beyond its defaults: runtime dependencies, Prettier and the reusable workflows each get PRs apart from the weekly one, and the versions that follow something else move by hand."
tags:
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
  - id: spec-watch-workflow
    resource: ../../.github/workflows/spec-watch.yml
    title: .github/workflows/spec-watch.yml, the daily spec check
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2027-01-01T05:50:38Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-28T16:37:44Z" }
  - { by: "human:jjloneman", at: "2027-01-01T06:09:21Z" }
---

# How Renovate updates okf-tools

Until [#68], nothing moved this repo's dependencies or action pins but a person. The owner runs Renovate for all their repos from one central runner, whose defaults set the weekly schedule, the 7-day wait, the commit messages, and one weekly PR each for `package.json`, the actions and jj-kit.

## Decision

As of 2026-12-28, from `renovate.json5`[^renovate-config], and a dry run of it on this repo with Renovate 45.44.5, the runner's version:

- **okf-tools has a config of its own, but no Renovate workflow and no secret.** The config holds only what differs from the runner's defaults, as the owner chose on [#68].
- **Runtime dependencies get a weekly PR of their own.** They ship, so `🦋 Changeset` fails their PR until someone adds a changeset, while a PR of dev dependencies passes with none[^require-changeset].
  - **Rejected:** the runner's one group for all of `package.json`. One runtime bump in it would make the whole weekly PR wait for a changeset pushed by hand.
  - **Rejected:** having Renovate write the changeset, as it does in jj-kit. The script that writes it is in jj-kit's own checkout and isn't published, so no other repo can run it.
- **Prettier gets a PR of its own, and the three packages it bundles to measure a line never move alone:** `emoji-regex`, `get-east-asian-width` and `narrow-emojis` stay at the versions Prettier bundles (see [How okf-verify writes and commits records](writes.md)).
  - Prettier 3.10.3 bundles `emoji-regex` 11.0.0 and `get-east-asian-width` 1.7.0, read from its `package.json` on 2026-12-28, so its PR needs both moved by hand, and a changeset.
  - **Rejected:** one group of Prettier and the three. Renovate would take each one's newest release, not the one Prettier bundles.
- **The reusable workflows' patch and minor action updates get a PR of their own**, apart from this repo's own workflows. No PR check runs `okf-dashboard.yml`[^okf-dashboard-workflow] or `okf-sign-off.yml`[^okf-sign-off-workflow], and callers get a change only with a release, so its PR note asks for a `patch` changeset and a read of the release notes.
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

- A weekly PR that passes on its own is one tap to merge; one that needs a commit first tends to wait.
- A version kept in step with another by hand would drift, or fail a check, if Renovate moved it alone.

## Consequences

- A Renovate PR that moves a pin changes workflow files that records cite. As of 2027-01-01, `okf check` lists those records to verify again unless each pin only moved within its action's major version, or within its minor for a 0.x action, as jj-kit's are, and nothing else in the file changed ([#577]; see [How okf check judges whether a sign-off still holds](trust-rules.md)). Verify them after the merge: a sign-off commit on Renovate's branch fails `🦋 Changeset`, and Renovate stops updating the branch.
- Nothing updates until the runner lists this repo, which happens there, after this config merges.
- The rules for a person merging these PRs are in [docs/workflows.md](../workflows.md#️-renovate).

## Links

- [#68] — the issue that adds Renovate, where the owner chose a config here with no workflow or secrets.
- [#577] — `okf check` no longer listing a record when a cited workflow's pin moves within its major version.

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^okf-dashboard-workflow]: `.github/workflows/okf-dashboard.yml`, the reusable dashboard workflow.

[^okf-sign-off-workflow]: `.github/workflows/okf-sign-off.yml`, the reusable sign-off workflow.

[^owner-approval-workflow]: `.github/workflows/owner-approval.yml`, whose one job runs only on the version PR.

[^pnpm-workspace]: `pnpm-workspace.yaml`, whose comment on the override says what it follows.

[^release-workflow]: `.github/workflows/release.yml`, the release workflow.

[^renovate-config]: `renovate.json5`, okf-tools' own Renovate rules.

[^require-changeset]: jj-kit's `require-changeset` at the commit `ci.yml` pins. Run on 2026-12-28 over made-up Renovate branches: a dev dependency bump and an action bump passed with no changeset, and a runtime bump failed.

[^spec-watch-workflow]: `.github/workflows/spec-watch.yml`, the daily spec check.

[#68]: https://github.com/jjloneman/okf-tools/issues/68
[#577]: https://github.com/jjloneman/okf-tools/issues/577
