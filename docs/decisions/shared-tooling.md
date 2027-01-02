---
type: Decision
title: "How okf-tools takes its tooling from jj-kit"
description: "okf-tools' lint, format, tsconfig, git hooks, changelog formatter, README badges and `AGENTS.md` size check, and its CI setup, changeset check, release, owner approval and Scorecard workflow, come from the owner's shared jj-kit, as exact-pinned packages and SHA-pinned actions and workflow calls, keeping only what this repo needs beyond them; developing needs Node 26, while the published package and its Node 22 test job stay on Node 22."
tags:
  - approvals
  - config
  - dependencies
  - eslint
  - github-actions
  - hooks
  - jj-kit
  - prettier
  - releases
  - testing
sources:
  - id: changeset-config
    resource: ../../.changeset/config.json
    title: .changeset/config.json, which names the changelog formatter
  - id: ci-workflow
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, the CI workflow
  - id: commit-msg
    resource: ../../.githooks/commit-msg
    title: .githooks/commit-msg, the commit-msg hook
  - id: eslint-config
    resource: ../../eslint.config.ts
    title: eslint.config.ts, the lint config
  - id: jj-kit-consuming
    resource: https://github.com/jjloneman/jj-kit/blob/57b7f6e61b54b2e6e5ebd257d3a51cf9b9955b10/docs/references/consuming.md
    title: jj-kit, consuming the kit
  - id: owner-approval-workflow
    resource: ../../.github/workflows/owner-approval.yml
    title: .github/workflows/owner-approval.yml, the caller of jj-kit's owner-approval action
  - id: pnpm-workspace
    resource: ../../pnpm-workspace.yaml
    title: pnpm-workspace.yaml, the install settings
  - id: pre-commit
    resource: ../../.githooks/pre-commit
    title: .githooks/pre-commit, the pre-commit hook
  - id: pre-push
    resource: ../../.githooks/pre-push
    title: .githooks/pre-push, the pre-push hook
  - id: prettier-config
    resource: ../../prettier.config.ts
    title: prettier.config.ts, the format config
  - id: release-workflow
    resource: ../../.github/workflows/release.yml
    title: .github/workflows/release.yml, the release workflow
  - id: renovate-config
    resource: ../../renovate.json5
    title: renovate.json5, okf-tools' own Renovate rules
  - id: scorecard-workflow
    resource: ../../.github/workflows/scorecard.yml
    title: .github/workflows/scorecard.yml, the caller of jj-kit's Scorecard workflow
  - id: tsconfig
    resource: ../../tsconfig.json
    title: tsconfig.json, the TypeScript config
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2027-01-02T07:35:50Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-15T00:16:23Z" }
  - { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
  - { by: "human:jjloneman", at: "2026-12-15T07:16:49Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
  - { by: "human:jjloneman", at: "2026-12-25T10:59:00Z" }
  - { by: "human:jjloneman", at: "2026-12-28T16:37:44Z" }
  - { by: "human:jjloneman", at: "2027-01-02T10:20:10Z" }
---

# How okf-tools takes its tooling from jj-kit

okf-tools kept its own ESLint and Prettier configs, tsconfig, git hooks, changelog formatter, setup action and release steps, and most of jj-kit, the owner's shared kit, was ported from them. Two copies drift, so [#69] moved this repo onto the kit and deleted the local copies.

## Decision

As of 2026-12-10, from the configs, hooks and workflows this record cites, following jj-kit's consumer guide[^jj-kit-consuming], and as of 2026-12-15 for `@jjloneman/jj-kit-eslint-config` 0.4.0, `scorecard.yml` and what [#458] and [#462] took: the size check, the badges and the owner approval:

- **Each piece comes from a jj-kit package, pinned exactly as a dev dependency:**
  - `eslint.config.ts` is `createConfig({ tsconfigRootDir, vitest: true })` from `@jjloneman/jj-kit-eslint-config`[^eslint-config], which brings the plugins, `no-dotted-jsdoc-param` among them, that this repo listed itself;
    - Its 0.4.0, taken in [#443], turned on two rules about comments: `jj-kit/max-comment-length` keeps each within 80 columns, and `jj-kit/header-comment-spacing` wants a blank line between a file's header comment and its first import, so a sorted import never moves above the header ([#418]).
    - **Rejected:** turning `jj-kit/max-comment-length` off until its comments were wrapped; its fixer wrapped most, and the other 40 were wrapped by hand in the same PR.
  - `prettier.config.ts` re-exports `@jjloneman/jj-kit-prettier-config`[^prettier-config];
  - `tsconfig.json` extends `@jjloneman/jj-kit-tsconfig`'s `lib.json`, then `node.json`[^tsconfig], since the package is published and `pnpm okf:verify` also runs `src/bin.ts` under Node's type stripping, which needs `.ts` imports;
  - each git hook is one line, `jj-kit-pre-commit`[^pre-commit], `jj-kit-commit-msg`[^commit-msg] and `jj-kit-pre-push`[^pre-push], from `@jjloneman/jj-kit-git-hooks`;
    - The commit-msg one, added in [#582], stops a commit whose message breaks the repo's format. `package.json`'s `jj-kit.commits.types` gives the emojis that differ from the kit's, and the `config` type the kit doesn't have.
      - The kit's own `perf`, `revert` and `style` pass too, though `AGENTS.md`'s table leaves them out.
      - It lists no scopes, so a mistyped one passes.
      - **Rejected:** listing them in `jj-kit.commits.scopes`, since each new area would then need a config change first.
    - The pre-commit line passes `--okf src/okf-bin.ts`, since okf-tools doesn't install itself, so the hook runs `okf check --fix` from this repo's source over the staged records and adds an `index.md` they made out of date to the commit ([#551]).
    - It covers less than `pnpm okf:check`, which stays out of the hook (see [How the repo's own checks catch problems before CI](tooling.md)): only an error in a staged file, or in an index it adds, stops the commit, never a warning or a `T` finding, such as a sign-off to renew. A commit that only deletes a record leaves its line in `index.md`, which `pnpm okf:check` then fails.
    - The source on disk runs, unstaged edits included, so a commit of a Markdown file stops while that source is broken. On 2026-12-25 the step added about 7 seconds to such a commit on a busy Mac, and other commits skip it.
    - **Rejected:** `--no-okf`, which would leave an unsorted tag or a stale index line for `pnpm check` or CI to find.
    - **Rejected:** `--okf` with the built file in `dist/`, which needs a build first and runs old code after an edit.
  - changelog lines come from `@jjloneman/jj-kit-changesets-changelog`, named in `.changeset/config.json`[^changeset-config], a port of the `scripts/changelog.ts` it replaced;
  - `pnpm agents:size` runs `jj-kit-agents-size` from `@jjloneman/jj-kit-agents-size`, in place of a test of this repo's own (see [How AGENTS.md stays under 24 KiB](agent-docs.md));
  - `pnpm badges` runs `jj-kit-readme-badges` from `@jjloneman/jj-kit-readme-badges`, which writes the README's badge row between its markers from `package.json`, and `pnpm badges:check` fails a stale one in CI's `🧹 Lint & format` job[^ci-workflow].
    - `package.json`'s `jj-kit.badges` asks for five badges the package row makes only when asked: `coverage`, `okf`, `pnpm`, `scorecard` and `typescript`.
    - `okfLabel` names the decisions bundle's badge `📚 decisions`, since the spec version's badge is already `📚 OKF`.
    - The spec version's badge, which the kit doesn't make, is the one entry in its `custom` list, so no badge is kept by hand. Its link is pinned to the spec's commit, so the PR that moves the pin changes the link in `package.json` and runs `pnpm badges` (see [Which OKF spec okf-tools follows](spec-pin.md)).
    - Four badges, OpenSSF Scorecard, the spec version, the decisions bundle and TypeScript, stayed by hand in a second row until [#462] took the package's 0.2.0, which added `custom`, `okfLabel`, `scorecard` and `typescript`.
    - **Rejected:** keeping the spec version's badge by hand, a second row for a badge `custom` writes exactly as it was.
  - **Rejected:** `tsconfig.json` extending `lib.json` alone, which needs relative imports to name the emitted `.js`.
- **Each CI step comes from a jj-kit action, pinned by commit SHA** (see [How okf-tools pins its actions](action-pins.md)):
  - `setup` in every `ci.yml` and `release.yml` job with its own steps that installs[^ci-workflow][^release-workflow], in place of `.github/actions/setup`; `okf-check.yml` still sets up its own, since it runs in its callers' checkouts;
  - `require-changeset` in the `🦋 Changeset` job, which also skips a Renovate PR that ships nothing; the job keeps its own `if:` that skips the version PR before any checkout;
  - `pack-release`, in a `📦 Plan and pack` job with `contents: read` alone, then `version-or-release`, in the `🦋 Version PR or publish` job that holds the write access and the OIDC token, in place of `changesets/action` and a `gh pr edit` step[^release-workflow].
    - Both pass `cache: false` to `setup`, and the release job keeps the whole install, not `install: root`, since the Changesets CLI and the changelog formatter `version-or-release` runs are dev dependencies.
  - `owner-approval` in the `🔏 Owner approval` job[^owner-approval-workflow], in place of `scripts/owner-approval/` (see [Why the version PR waits for the owner's approval](version-pr-owner-approval.md)).
  - The `release` script, which ran `changeset publish` on a local build, is gone with the step that called it.
  - Every job keeps its name, so the ruleset's required checks are unchanged.
- **The Scorecard job comes from a jj-kit reusable workflow**, which `scorecard.yml` calls by commit SHA[^scorecard-workflow] (see [How okf-tools scans its own security](security-scanning.md)).
- **jj-kit's `renovate/actions` preset**, which updates the kit's action pins, comes through the owner's central Renovate runner, whose defaults extend it, so `renovate.json5`[^renovate-config] doesn't name it, as of 2026-12-28 (see [How Renovate updates okf-tools](renovate.md)).
- **What stays local:**
  - the `jsdoc/require-jsdoc` block, since the kit doesn't bring `eslint-plugin-jsdoc` (see [How the repo's own checks catch problems before CI](tooling.md)), and `vitest/expect-expect` taking `fc.assert` and `expectTypeOf` as assertions[^eslint-config];
  - `lib` and `target` at `ES2022` in `tsconfig.json`, for the `engines.node` floor of 22, below the kit's `es2025`[^tsconfig];
  - the `eslint-plugin-tsdoc>@typescript-eslint/utils` override in `pnpm-workspace.yaml`, since pnpm reads overrides only from the root project[^pnpm-workspace];
  - `package.json`'s `okf` block, `engines`, `files`, `imports` and `publishConfig`, and `.changeset/config.json`'s `access: "public"`[^changeset-config].
- **What jj-kit offers that this repo doesn't take**, as of 2026-12-15:
  - the workflow lockfile, with its Renovate preset and `jj-kit/pinned-uses`' `lockfile` option, which [How okf-tools pins its actions](action-pins.md) rejects;
  - the badges `codeql`, `dependencies`, `lastCommit`, `prettier`, `release`, `stars` and `vscode` add, which the README never had; `codeql` also needs a `codeql.yml`, which GitHub's default setup doesn't have;
  - `jj-kit-pre-push --test`, since CI runs the suite and the hook only typechecks;
  - the Prettier zsh config, the bundler tsconfig and the ESLint options for TSX, extra JSONC files and module sorting, which have no files here to apply to.
- **The owner's own packages skip the 7-day release-age floor**, by `minimumReleaseAgeExclude: ["@jjloneman/*"]`[^pnpm-workspace], so a kit fix is usable the day it ships; their own dependencies still wait.
- **Developing needs Node 26, the kit's floor**, which `devEngines` enforces with an error; `engines` stays `>=22`.
  - The `🧪 Tests (Node 22)` job installs on Node 26 with `setup`, then puts Node 22 on `PATH` with `actions/setup-node` and runs Vitest's own binary with `node`, never through pnpm, which would check `devEngines` again[^ci-workflow].
    - A test that loads the repo's ESLint config is skipped there and runs in the Node 26 job, since the kit's lint plugin uses syntax Node 22 can't parse, as of 0.5.0.
  - **Rejected:** `devEngines` `onFail: "warn"`, which would let any developer run the kit's Node-26-only tools on an older Node with only a warning.
  - **Rejected:** `setup`'s `node-version: 22` for that job, whose install `devEngines` refuses.
- **Each module is imported once**, as the kit's `consistent-type-imports` and `no-duplicate-imports` ask: `import type` when every name it takes is a type, and otherwise an inline `type` specifier, `import { type A, b }`; adopting the kit merged each module's separate `import type` and value import into one, in 166 files, by a scripted edit.
  - **Rejected:** a local override keeping separate `import type` lines, which would keep one more rule apart from the kit.

## Why

- One copy of each config across the owner's repos: a fix in the kit reaches this repo by a version bump, not by porting it back.
- Keeping only what differs makes each local setting visible, with its reason, rather than buried in a copy.

## Consequences

- A lint or format change is made in jj-kit and arrives with its release; this repo's `eslint.config.ts` holds only the blocks above.
- The kit's packages run only on Node 26, so a contributor on an older Node gets `devEngines`' error from any `pnpm` script.
- Until 2026-12-10, two kit bugs each needed a disable comment here, and [#324] dropped both with the bump to `@jjloneman/jj-kit-eslint-config` 0.2.0:
  - `jj-kit/pinned-uses` 0.1.0 accepted only `# vX.Y.Z` after a SHA, so each kit pin, whose comment is `# <name>@<version>`, carried an `eslint-disable-next-line` ([jj-kit#122]);
  - `@stylistic/lines-around-comment` wanted a blank line above a union's first member's doc comment, which Prettier removes after `=`, so `src/skills.ts` carried an `eslint-disable-line` ([jj-kit#136]).

## Links

- [#69] — the issue that moved this repo onto jj-kit.
- [#324] — the jj-kit bump that dropped the two disable comments.
- [#68] — Renovate for this repo, whose runner brings the kit's `renovate/actions` preset.
- [#418] — adopting the header-comment rule.
- [#443] — the Scorecard workflow, and the lint bump its pin needed.
- [#458] — the size check, the badges, the owner approval and the version bumps.
- [#462] — the last four badges, and the owner approval's 0.1.1.
- [#551] — the pre-commit hook running this repo's own `okf` on its staged records.
- [#582] — the commit-msg hook.
- [jj-kit#122] — `jj-kit/pinned-uses` accepting the kit's own pin comment.
- [jj-kit#136] — the kit's `lines-around-comment` fix that stops it fighting Prettier over a union member's doc comment.

[^jj-kit-consuming]: jj-kit's consumer guide, `docs/references/consuming.md`, says what to install, write and delete for each package and action.

[^eslint-config]: `eslint.config.ts`, the lint config.

[^prettier-config]: `prettier.config.ts`, the format config.

[^tsconfig]: `tsconfig.json`, the TypeScript config.

[^commit-msg]: `.githooks/commit-msg`, the commit-msg hook.

[^pre-commit]: `.githooks/pre-commit`, the pre-commit hook.

[^pre-push]: `.githooks/pre-push`, the pre-push hook.

[^changeset-config]: `.changeset/config.json`, which names the changelog formatter.

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^release-workflow]: `.github/workflows/release.yml`, the release workflow.

[^renovate-config]: `renovate.json5`, okf-tools' own Renovate rules.

[^owner-approval-workflow]: `.github/workflows/owner-approval.yml`, the caller of jj-kit's `owner-approval` action.

[^scorecard-workflow]: `.github/workflows/scorecard.yml`, the caller of jj-kit's Scorecard workflow.

[^pnpm-workspace]: `pnpm-workspace.yaml`, the install settings.

[#68]: https://github.com/jjloneman/okf-tools/issues/68
[#69]: https://github.com/jjloneman/okf-tools/issues/69
[#324]: https://github.com/jjloneman/okf-tools/issues/324
[#418]: https://github.com/jjloneman/okf-tools/issues/418
[#443]: https://github.com/jjloneman/okf-tools/issues/443
[#458]: https://github.com/jjloneman/okf-tools/issues/458
[#462]: https://github.com/jjloneman/okf-tools/issues/462
[#551]: https://github.com/jjloneman/okf-tools/issues/551
[#582]: https://github.com/jjloneman/okf-tools/issues/582
[jj-kit#122]: https://github.com/jjloneman/jj-kit/issues/122
[jj-kit#136]: https://github.com/jjloneman/jj-kit/pull/136
