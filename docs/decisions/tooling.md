---
type: Decision
title: How the repo's own checks catch problems before CI
description: Every test gets a 20-second timeout, three times the slowest measured under two coverage runs at once, and pnpm check ends with okf check --strict on both bundles, as CI runs it.
tags:
  - checks
  - ci
  - eslint
  - okf-check
  - testing
sources:
  - id: ci-workflow
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, the CI workflow
  - id: vitest-config
    resource: ../../vitest.config.ts
    title: vitest.config.ts, the test runner's config
status: draft
generated: { by: claude-code/claude-opus-5-5, at: 2026-11-28T23:35:09Z }
---

# How the repo's own checks catch problems before CI

A review of the sessions that shipped #132 to #150 found problems the repo's own tooling let through to CI or to the owner's review, each costing a rerun or a fix round. This record holds what each check now catches locally, and the options each choice beat.

## Decision

As of 2026-11-28:

- **Every test gets a 20-second timeout**, set by `testTimeout` in `vitest.config.ts`, in place of vitest's 5 seconds.[^vitest-config]
  - Measured on an 8-core Mac under `pnpm test:coverage`: alone, the slowest test took 2.5 seconds and the slowest property test 1.0; with a second coverage run going at once, `src/repo.test.ts`'s byte-reading fast-check property took 6.8 and 6.6 seconds, and `edit.property.test.ts`'s "changes only the signer's at when verified again" took 5.6 and 5.7. Both runs failed those two tests on the 5-second default, the same timeouts #169, #172 and #177 met.
  - 20 seconds is three times the slowest, and still ends a hung test well inside CI's job.
  - **Rejected:** a timeout on the five `*.property.test.ts` files alone, by a vitest project of their own or a per-file option, which misses `src/repo.test.ts`, the slowest of all, and any property test written in a unit test's file later.
  - **Rejected:** a smaller `numRuns`, which tests less to save time only on a busy machine.
- **`pnpm check` ends with `pnpm okf:check`**, which runs `okf check --strict` on `okf.bundles`, both bundles, as CI's `📚 Decision records` job does.[^ci-workflow]
  - It runs last, after `lint:fix` and `format` have rewritten what they will, so it judges the files as they'll be committed.
  - A warning fails it under `--strict`, so a record left unstamped after a file it cites changed fails as `T007` before the push, as tried on 2026-11-28 by appending a line to `vitest.config.ts`.
  - **Rejected:** running it in the pre-commit hook, which runs on every commit, such as a code commit whose records are re-stamped in the next one, as this repo's PRs do.
  - **Rejected:** `okf check --changed`, which CI doesn't pass, so a finding on a record the branch didn't touch would still show first in CI.

## Why

- A timeout that only a busy machine crosses fails a run that tests nothing wrong, and costs a full coverage rerun of about two minutes.
- A `T007` first seen in CI costs a second push and CI run, as on #135, or a second review pass, as on #136.

## Links

- [Issue #132](https://github.com/jjloneman/okf-tools/issues/132), the first of the sessions reviewed
- [Issue #135](https://github.com/jjloneman/okf-tools/issues/135), which met a `T007` first in CI
- [Issue #136](https://github.com/jjloneman/okf-tools/issues/136), which caught one only in its second review pass
- [Issue #150](https://github.com/jjloneman/okf-tools/issues/150), the last of them
- [Issue #156](https://github.com/jjloneman/okf-tools/issues/156), which collected these gaps
- [Issue #169](https://github.com/jjloneman/okf-tools/issues/169), whose session met a property-test timeout under coverage
- [Issue #172](https://github.com/jjloneman/okf-tools/issues/172), whose session met one too
- [Issue #177](https://github.com/jjloneman/okf-tools/issues/177), whose session met one too

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^vitest-config]: `vitest.config.ts`, the test runner's config.
