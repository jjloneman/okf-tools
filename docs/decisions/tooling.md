---
type: Decision
title: "How the repo's own checks catch problems before CI"
description: "Every test but the linear-time ones gets a 20-second timeout, three times the slowest measured under two coverage runs at once; vitest's forks pool is set by name; every ci.yml job with steps of its own sets timeout-minutes; pnpm check ends with okf check --strict on both bundles, as CI runs it; and eslint-plugin-jsdoc's require-jsdoc fails a missing doc comment on an export, a function declaration, a top-level const or let, or any property of a type, inline literals included."
tags:
  - ci
  - eslint
  - okf-check
  - sources
  - testing
  - tsdoc
sources:
  - id: ci-workflow
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, the CI workflow
  - id: eslint-config
    resource: ../../eslint.config.ts
    title: eslint.config.ts, the lint config
  - id: eslint-plugin-jsdoc
    resource: https://github.com/gajus/eslint-plugin-jsdoc/blob/main/docs/rules/require-jsdoc.md
    title: eslint-plugin-jsdoc, the require-jsdoc rule
  - id: timing
    resource: ../../test/timing.ts
    title: test/timing.ts, what the linear-time tests share
  - id: vitest-config
    resource: ../../vitest.config.ts
    title: vitest.config.ts, the test runner's config
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T03:27:45Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-15T07:16:49Z" }
  - { by: "human:jjloneman", at: "2026-12-15T17:58:37Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:24:21Z" }
  - { by: "human:jjloneman", at: "2026-12-16T03:34:23Z" }
---

# How the repo's own checks catch problems before CI

A review of the sessions that shipped #132 to #150 found problems the repo's own tooling let through to CI or to the owner's review, each costing a rerun or a fix round. This record holds what each check now catches locally, and the options each choice beat.

## Decision

As of 2026-11-28:

- **Every test but the linear-time ones gets a 20-second timeout**, set by `testTimeout` in `vitest.config.ts`, in place of vitest's 5 seconds.[^vitest-config]
  - Measured on an 8-core Mac under `pnpm test:coverage`: alone, the slowest test took 2.5 seconds and the slowest property test 1.0; with a second coverage run going at once, `src/repo.test.ts`'s byte-reading fast-check property took 6.8 and 6.6 seconds, and `edit.property.test.ts`'s "changes only the signer's at when verified again" took 5.6 and 5.7. Both runs failed those two tests on the 5-second default, the same timeouts #169, #172 and #177 met.
  - 20 seconds is three times the slowest, and still ends a hung asynchronous test well inside CI's job.
  - **Setup and teardown steps get the same 20 seconds**, as of 2026-12-16, set by `hookTimeout` in place of vitest's 10: on #483, a slow CI runner failed four tests with "Hook timed out in 10000ms", none of them changed there, and the same commit passed when the job ran again ([#484]).[^vitest-config]
  - **The linear-time tests, the ones that call `measureGrowth`, get none**, as of 2026-12-15: each takes `LINEAR_TIME_OPTIONS`, and `measureGrowth` throws in a test that doesn't.[^timing]
    - At a load average of about 170 on the same Mac, `src/issue-links.test.ts`'s failed 3 runs of 3 with "Test timed out in 20000ms", while the growth it measures read 6 to 10 times, against a limit of 32 ([#450]).
    - They are synchronous, and vitest can't interrupt a synchronous test: its timeout only fails one that has already finished. So it was a wall-clock budget, and turning it off loses no protection from a hang, which only the CI job's `timeout-minutes` ends, as below.
    - **Rejected:** a longer timeout, which is the same budget, crossed at a higher load.
    - **Rejected:** smaller inputs for the slowest one, where the linear work on each line hides a quadratic scan.
  - **Rejected:** a timeout on the five `*.property.test.ts` files alone, by a vitest project of their own or a per-file option, which misses `src/repo.test.ts`, the slowest of all, and any property test written in a unit test's file later.
  - **Rejected:** a smaller `numRuns`, which tests less to save time only on a busy machine.
- **The tests run in vitest's `forks` pool, set by name** in `vitest.config.ts`, as of 2026-12-15 ([#471]).[^vitest-config]
  - The linear-time tests read the CPU time of the whole process[^timing], and `forks` never runs two test files at once in one process, as `threads` does.
  - It's the default of vitest 5.0.4 too, so it changes nothing today.
  - **Rejected:** leaving it to vitest's default. A new default could add other files' work to the reading, and the tests could fail or pass wrongly with no hint why.
- **Every `ci.yml` job with steps of its own sets `timeout-minutes`**, as of 2026-12-15, in place of GitHub's default of 6 hours: 15 for `🧪 Tests`, and 10 for `🦋 Changeset`, `🧹 Lint & format`, `📦 Package` and `🔷 Typecheck` ([#470]).[^ci-workflow]
  - In the 76 runs that passed among the last 100 on 2026-12-15, the slowest tests job took 130 seconds and the slowest of the others, lint, 80, so each limit leaves about 7 times that or more for a slow runner.
  - `📚 Decision records` sets none: it calls `okf-check.yml`, and GitHub takes no `timeout-minutes` on [a job that calls a reusable workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations). The jobs inside `okf-check.yml` keep the 6 hours, since a limit there would reach every caller's runs too.
  - **Rejected:** a limit on `🧪 Tests` alone. An install or a download that hangs holds any of the others just as long.
  - **Rejected:** 5 minutes for every job, as `owner-approval.yml` sets, only about twice the slowest tests job.
- **`pnpm check` ends with `pnpm okf:check`**, which runs `okf check --strict` on `okf.bundles`, both bundles, as CI's `📚 Decision records` job does.[^ci-workflow]
  - Locally it compares against `origin/HEAD`, as [What a record counts as changed against](base-ref.md) says, where CI first points `origin/HEAD` at the pull request's base, so a stale local `origin/HEAD` can judge a different base.
  - It runs last, after `lint:fix` and `format` have rewritten what they will, so it judges the files as they'll be committed.
  - A warning fails it under `--strict`. A record whose cited file changed shows as `T007`, a notice since [#366], so it doesn't fail: the record is left as it is, never re-stamped for that, and named for the owner to sign off again with `okf verify`.
  - **Rejected:** running it in the pre-commit hook, which would refuse every commit until then, a work-in-progress commit included, while `pnpm check` runs only when asked.
  - **Rejected:** `okf check --changed`, which CI doesn't pass, so a finding on a record the branch didn't touch would still show first in CI.
- **`eslint-plugin-jsdoc`'s `require-jsdoc` fails a missing doc comment**[^eslint-config] on every export, every function declaration, every top-level `const` and `let`, and every property of a type, a named `type` alias's or an inline literal's, such as a function's object parameter, a return type, or a type argument like `Outcome<{ … }>`, as AGENTS.md's "TSDoc every export, and give every property of a named type its own doc comment" asks.
  - It checks function declarations by default, not arrow functions or methods; its `contexts` take AST selectors[^eslint-plugin-jsdoc]: `ExportNamedDeclaration`, `TSPropertySignature`, `TSMethodSignature`, `TSIndexSignature`, `PropertyDefinition`, an `ExportDefaultDeclaration` of anything but a bare name, since `export default CONFIG` names a constant declared above, and `Program > VariableDeclaration[kind=/^(?:const|let)$/]`, a `const` or `let` at a file's top level; `no-var` already refuses a `var`.
  - The method, index and class-property selectors found nothing on 2026-11-28; they keep a member written that way from passing undocumented.
  - Its fixer is off: on 2026-11-28 it inserted an empty doc comment, which the rule then passed.
  - `tsdoc/syntax` still checks what a comment says; this rule checks that there is one, and neither judges whether it's right, which stays the reviewer's.
  - On 2026-11-28 it found 857 missing doc comments in 66 files, 619 of them on functions' object parameters, all fixed in the same PR with no rule disabled: most by a doc comment, a few by an `Outcome<T>` return type or by one named type for a literal a file's functions repeat.
  - Version 65.5.1, the newest published at least 7 days before, as the moratorium asks.
  - As of 2026-12-10 it's the one rule block `eslint.config.ts` keeps beside jj-kit's shared config, which doesn't bring `eslint-plugin-jsdoc`, scoped to TypeScript files (see [How okf-tools takes its tooling from jj-kit](shared-tooling.md)).
  - **Rejected:** a local rule beside `no-dotted-jsdoc-param`, then the repo's own and now jj-kit's. The plugin's selectors already reach every place a doc belongs, and a local rule would be one more thing to test and keep.
  - **Rejected:** only named types' properties and function parameters. A return type or a type argument is read in the same tooltip, and #177's undocumented parameter was the kind of gap this leaves open.
  - **Every top-level `const` and `let` gets one too**, exported or not, test fixtures included: each its own, with none shared by a group of bindings.
    - The owner's standards ask it of every module constant, and the owner asked on #191's PR for the top-level `let`s too, which hold the state a test file's `beforeEach` resets, such as the lines a run printed.
    - On 2026-11-29 the selector found 166 missing in 63 files, all fixed in #191's PR with no rule disabled.
      - 123 were constants in 60 files, 29 of them a test file's `const { repo } = useTestRepo()`: 23 got their doc by turning the block comment above into a doc comment, the rest a new one.
      - 43 were `let`s in 18 test files, each with a new one.
    - An exported binding was already checked, as an `ExportNamedDeclaration`; the selector reaches the rest, and never one inside a function.
    - **Rejected:** `Program > VariableDeclaration[kind='const']`, constants only, which leaves a test file's shared state undocumented.
    - **Rejected:** a selector with no `Program >`, which reaches every binding inside a function too.
    - **Rejected:** fixing them in #156's PR, which already held 857 fixes, so it was #191.

## Why

- A timeout that only a busy machine crosses fails a run that tests nothing wrong, and costs a full coverage rerun of about two minutes.
- A `T007` first seen in CI costs a second push and CI run, as on #135, or a second review pass, as on #136.
- A missing doc comment that only a reviewer looks for gets missed: the owner found 9 on #140 and about 14 on #146 after several review passes, and another on #177.

## Links

- [Issue #132][#132], the first of the sessions reviewed
- [Issue #135][#135], which met a `T007` first in CI
- [Issue #136][#136], which caught one only in its second review pass
- [Issue #140][#140], whose review found 9 missing property docs
- [Issue #146][#146], whose review found about 14
- [Issue #150][#150], the last of them
- [Issue #156][#156], which collected these gaps
- [Issue #169][#169], whose session met a property-test timeout under coverage
- [Issue #172][#172], whose session met one too
- [Issue #177][#177], whose session met one too, and whose review found an undocumented object parameter
- [Issue #191][#191], which added a doc comment on every top-level `const` and `let`
- [Issue #450][#450], whose linear-time tests crossed the timeout on a loaded machine
- [#366] — `T007` as a notice, so a cited file's change no longer fails `pnpm okf:check`.
- [Issue #470][#470], which set `ci.yml`'s job limits
- [Issue #471][#471], which set the `forks` pool by name
- [Pull request #483][#483], whose tests failed in their setup steps on a slow runner
- [Issue #484][#484], which gave setup steps the tests' limit

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^eslint-config]: `eslint.config.ts`, the lint config.

[^eslint-plugin-jsdoc]: eslint-plugin-jsdoc's `require-jsdoc` rule.

[^timing]: `test/timing.ts`, what the linear-time tests share.

[^vitest-config]: `vitest.config.ts`, the test runner's config.

[#132]: https://github.com/jjloneman/okf-tools/issues/132
[#135]: https://github.com/jjloneman/okf-tools/issues/135
[#136]: https://github.com/jjloneman/okf-tools/issues/136
[#140]: https://github.com/jjloneman/okf-tools/issues/140
[#146]: https://github.com/jjloneman/okf-tools/issues/146
[#150]: https://github.com/jjloneman/okf-tools/issues/150
[#156]: https://github.com/jjloneman/okf-tools/issues/156
[#169]: https://github.com/jjloneman/okf-tools/issues/169
[#172]: https://github.com/jjloneman/okf-tools/issues/172
[#177]: https://github.com/jjloneman/okf-tools/issues/177
[#191]: https://github.com/jjloneman/okf-tools/issues/191
[#366]: https://github.com/jjloneman/okf-tools/issues/366
[#450]: https://github.com/jjloneman/okf-tools/issues/450
[#470]: https://github.com/jjloneman/okf-tools/issues/470
[#471]: https://github.com/jjloneman/okf-tools/issues/471
[#483]: https://github.com/jjloneman/okf-tools/pull/483
[#484]: https://github.com/jjloneman/okf-tools/issues/484
