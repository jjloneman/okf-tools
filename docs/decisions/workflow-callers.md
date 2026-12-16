---
type: Decision
title: "How okf init writes the workflow callers"
description: "`okf init --workflows` writes `.github/workflows/okf-check-caller.yml`, `--sign-off-environment <name>` also `okf-sign-off-caller.yml`, and `--dashboard` `okf-dashboard-caller.yml`, files it owns whole, pinned to the commit the installed release was built from, which its build stamps into `dist/release.json`; every later `okf init` refreshes them, keeping the names, the check caller's triggers, the dashboard caller's branches and the `with:` inputs, and `--check` fails a caller that's missing, foreign, pinned to another release or out of date."
tags:
  - ci
  - github-actions
  - okf-dashboard
  - okf-init
  - okf-sign-off
  - permissions
  - refusals
  - releases
  - safety
sources:
  - id: caller-file
    resource: ../../src/caller-file.ts
    title: src/caller-file.ts, what okf init does with one caller's file
  - id: dashboard-caller
    resource: ../../src/dashboard-caller.ts
    title: src/dashboard-caller.ts, the dashboard caller's triggers
  - id: init-check
    resource: ../../src/init-check.ts
    title: src/init-check.ts, okf init --check
  - id: init-workflows
    resource: ../../src/init-workflows.ts
    title: src/init-workflows.ts, okf init's GitHub Actions half
  - id: options-init
    resource: ../../src/options/init.ts
    title: src/options/init.ts, okf init's flags and usage
  - id: other-callers
    resource: ../../src/other-callers.ts
    title: src/other-callers.ts, the other workflow files that call okf-tools' reusable workflows
  - id: release-stamp
    resource: ../../src/release-stamp.ts
    title: src/release-stamp.ts, the release stamp okf init reads
  - id: release-stamp-script
    resource: ../../scripts/release-stamp/stamp.ts
    title: scripts/release-stamp/stamp.ts, the release stamp the build writes
  - id: reusable-workflows
    resource: ../../src/reusable-workflows.ts
    title: src/reusable-workflows.ts, the inputs, permissions and secrets of okf-tools' reusable workflows
  - id: workflow-callers
    resource: ../../src/workflow-callers.ts
    title: src/workflow-callers.ts, how a caller is read back and written
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T04:41:08Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T03:47:27Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:16:23Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:31:39Z" }
  - { by: "human:jjloneman", at: "2026-12-16T01:33:50Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
---

# How okf init writes the workflow callers

A repo that adopted `okf-check.yml` and `okf-sign-off.yml` wrote their callers by hand, since GitHub takes a called workflow's triggers, permissions and secrets only from its caller. Those callers drifted from what each release needed, and nothing caught it: 0.5.0 removed two inputs, and a caller still passing one failed the whole run before any job started; 0.6.0 made every caller of `okf-check.yml` grant `pull-requests: write` and `statuses: write`, so a caller that only moved its pin failed at startup. [#374] gave `okf init`, which already keeps the agent block, the skills and the merge driver's lines current, the callers too, for repos such as the one [jj-kit#112] sets up.

## Decision

As of 2026-12-13, from `src/init-workflows.ts`[^init-workflows], `src/workflow-callers.ts`[^workflow-callers], `src/reusable-workflows.ts`[^reusable-workflows], `src/init-check.ts`[^init-check], `src/options/init.ts`[^options-init], `src/release-stamp.ts`[^release-stamp], `scripts/release-stamp/stamp.ts`[^release-stamp-script] and the README, and as of 2026-12-15 from `src/caller-file.ts`[^caller-file] and `src/dashboard-caller.ts`[^dashboard-caller]:

- **The callers are files `okf init` owns whole**, `.github/workflows/okf-check-caller.yml`, `.github/workflows/okf-sign-off-caller.yml` and, as of 2026-12-15 ([#208]), `.github/workflows/okf-dashboard-caller.yml`, each opening with a marker line, ``# Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh it.``, the owner's call on [#374].
  - A file there without the marker is refused, and nothing is written, as a skill `okf init` didn't write is.
  - **Rejected:** a marked block inside the repo's own CI workflow, which means splicing a job into a file every repo writes differently, and runs the check under whatever triggers that file has.
  - **Rejected:** one file holding both callers, where every issue comment would start the check caller's file too, and the two couldn't be turned off apart.
  - The required check's name doesn't change with the file: it's `<calling job's name> / 🩺 OKF check`, and the job's name, `📚 OKF records` by default, is a kept choice, so a repo moving its job out of its CI workflow keeps its ruleset.
- **`--workflows` writes the check caller, and `--sign-off-environment <name>` also writes the sign-off caller, with that environment, and implies `--workflows`**, the owner's call on [#374].
  - The sign-off caller is useless until the GitHub App and its environment exist, which `okf init` can't set up, and it starts a run on every issue comment, so writing it is a deliberate ask that names the one value `okf init` can't guess.
  - When it creates the sign-off caller, it turns on `checkbox`, `commands` and `manual` there, and `review-comments` and `sign-off-checkbox` in the check caller, saying so when the check caller already existed: the setup okf-tools runs on itself. After that they're kept choices.
  - The check caller is first written with `review-comments: true`, so a check-only repo gets the sign-off comment and the `⏳ OKF drafts` status on pull requests with drafts.
  - `--check` takes `--workflows`, but not `--sign-off-environment`, as it takes no `--bundle` or `--by`.
  - **Rejected:** `--workflows` writing both, which would give a repo without the App a workflow that runs on every comment and fails on any `/okf verify`.
  - **Rejected:** a list value, `--workflows check,sign-off`, since the environment still needs its own flag.
- **`--dashboard` writes the dashboard caller alone, and neither of the others implies it**, as of 2026-12-15, the owner's pick on [#208], since it writes issues, which no repo should get unasked (see [How okf dashboard lists the records to verify](dashboard.md)). `--check` takes it, as it takes `--workflows`.
  - It runs on a push to the branches it names and from the Actions tab. It's first written with the branch `origin/HEAD` names, or `main` when git names none, and says which.
  - **The branches are kept after that, not read from git again**, since a checkout in CI has no `origin/HEAD`, so `--check` there would fail every repo whose default branch isn't `main`.
  - A dashboard caller that names no branch under `on.push.branches` is refused, since nothing but a manual run would start it.
  - **Its boxes are turned on by hand**, as of 2026-12-16 ([#438]): set `checkbox: true` and `environment` under `with:`, and the next `okf init` adds `issues` with `edited` to the triggers, the app's two secrets and the installed `okf-version`, as that job needs. A caller with `checkbox` set to an expression, or on with no `environment`, is refused (see [How a record is signed off from the dashboard](dashboard-sign-off.md)).
- **A caller `okf init` wrote is refreshed by every later `okf init`, with or without the flags**, as a Copilot file that holds the agent block is, so an upgrade never depends on remembering a flag.
- **Each caller is pinned to the commit the installed release was built from**, `uses: jjloneman/okf-tools/.github/workflows/<file>@<sha> # v<version>`, so the workflow and the okf that runs it are the same release.
  - **The build stamps the commit**: `pnpm build` ends with `scripts/release-stamp/bin.ts`, which writes `dist/release.json`, the run's `GITHUB_SHA` and the package's version, only in a GitHub Actions `push` run on `jjloneman/okf-tools`'s `main`.
    - `release.yml` builds what it publishes in that run, and changesets tags the commit the run checked out, so the stamp names the tagged commit; as of 2026-12-13, every tag `release.yml` made, v0.2.0 to v0.6.0, points at its version PR's squash commit, and 0.6.0's publishing run's head is the commit `v0.6.0` points at.
    - CI's package job on a `main` push writes one too; it never publishes, so it's harmless.
    - A run that published but failed to push its tag is retried by re-running that same run, since a new run on a later commit would tag that commit while the published stamp names the earlier one; `docs/workflows.md` says so.
  - **`okf init` reads it from the package root**, checking that the commit is 40 hex digits and the version matches `package.json`'s.
  - **With no stamp**, as in a source checkout, `--workflows`, `--sign-off-environment` and `--dashboard` refuse, writing nothing; a plain `okf init` leaves the callers as they are and says why; and `--check` fails each caller it wrote, since it can't tell whether one is current.
  - **Rejected:** looking the tag up at run time, with `git ls-remote` or the GitHub API, which makes `okf init --check` in CI depend on the network.
  - **Rejected:** npm's `gitHead`, which the registry holds for neither 0.5.0 nor 0.6.0, and which never reaches the installed files.
  - **Rejected:** writing the commit in the version PR, whose squash commit, the one tagged, doesn't exist until it merges.
- **The check caller's `okf-version`, and the dashboard caller's, is left out by default, and a value the repo sets is moved to the installed version on every refresh**, the owner's call on [#374]; the sign-off caller's, which that workflow requires, is always the installed version, and so is the dashboard caller's with its boxes on.
  - Left out, the check runs the okf the repo's pnpm lockfile installs, the path okf-tools' own CI runs, and the one [jj-kit#112] chose; a repo without pnpm sets it once.
  - **Rejected:** always the installed version, which overrides that choice, and runs every caller on a path this repo's CI never runs.
  - **Rejected:** always left out, which no repo without pnpm could use.
- **A refresh keeps the repo's choices and rewrites the rest**, comments included, which the marker's comment lines say:
  - kept: the workflow's and the job's names, the check caller's triggers, first written as `pull_request: {}` alone, the dashboard caller's branches, and each `with:` input the installed release declares, checked against its declared type, a `${{ … }}` expression allowed;
  - rewritten: the marker, the pin and its tag, the sign-off caller's `okf-version`, the top-level `permissions: {}` and the job's own, the `secrets`, the check caller's `concurrency`, and the sign-off caller's triggers, which follow its inputs: `issue_comment` with `created` for `commands` and `edited` for `checkbox`, and `workflow_dispatch` with `paths` and `pull-request` for `manual`.
  - **An input the installed release doesn't declare is dropped, and named**, since GitHub fails the whole run on one, as in 0.5.0.
  - **Refused, writing nothing:** a caller that doesn't parse or holds other than one job, a kept value of the wrong type, a sign-off caller with none of `checkbox`, `commands` and `manual` on, whose triggers would be empty, or with one of them set to an expression, from which no trigger can be read.
  - **Rejected:** patching only the pin in a file the repo owns, which keeps every hand edit but can't add a trigger or a permission a new release needs.
- **`okf init --check` fails a caller**, naming its first reason and going on to the rest, when it's missing though its flag asks for it, or, for the check caller, the sign-off caller exists without it; isn't okf's; can't be refreshed, as above; is pinned to another release, or there's no stamp to compare with; passes an input the release doesn't declare; grants less than the release's jobs ask for; or differs from what a refresh would write, compared after normalizing line endings, so a CRLF checkout passes.
  - It also fails a check caller with `sign-off-checkbox: true` when no caller of `okf-sign-off.yml` answers the checkbox, the pairing `okf-check.yml`'s input describes: the sign-off caller with `checkbox: true`, or, when there's none of okf's, a file at its path that okf didn't write, or any other workflow file that calls `okf-sign-off.yml`, whose inputs are the repo's to keep right.
  - A bump of `@jjloneman/okf-tools` alone fails it until `okf init` runs in the same pull request, which moves the pins with it: the drift check working.
  - **A repo can keep only the callers**, as of 2026-12-15 ([#475]): it lists `agent-block`, `merge-driver` and `skills` in `okf.skip`, and `okf init --check` then passes while its callers are current, and fails when one isn't. Until then it failed for the files the repo left out (see [What `okf init` writes](init.md)).
- **Another workflow file that calls a reusable workflow whose caller `okf init` keeps here is named**, found by a `uses:` line, not commented out, naming `jjloneman/okf-tools/.github/workflows/<file>@`, with a line saying both run and which job to remove; it's never edited.[^other-callers]
- **A caller path `okf init` can't read, such as a symlink to outside the repo, a broken one, or a folder, is refused only when `okf init` would write it**, as every file `okf init` writes is: the check caller's when the flags ask for the callers or the sign-off caller is okf's, the sign-off caller's when the flags ask, and the dashboard caller's under `--dashboard`. Otherwise that path reads as a file `okf init` didn't write, which it leaves alone and, for the sign-off caller's, which answers the checkbox, and the others are still read, so a repo that never asked for the callers runs `okf init` and `--check` as before.
- **The inputs, permissions and secrets `okf init` writes are constants, `CHECK_WORKFLOW`, `DASHBOARD_WORKFLOW` and `SIGN_OFF_WORKFLOW`**, which a test reads each reusable workflow against, and which another checks are one for each: each input's name, type and `required`, the highest access per scope across each workflow's jobs, and the secrets' names, so a release never writes a caller its own workflow refuses.
  - Another test runs each caller `okf init` writes through this repo's Prettier and ESLint configs, which lint workflow YAML, so a refresh never fights a formatter, and the README's examples are checked against the text it writes.
- **okf-tools' own `ci.yml`, `dashboard.yml` and `sign-off.yml` stay hand-written**, calling `./.github/workflows/…`, so every change to a reusable workflow runs here before it's released.

## Why

- A caller is configuration a release depends on, so it should come from the release, as the agent block does, with a `--check` that makes the drift visible in CI and the fix one command.
- Owning the file whole lets a refresh add whatever a release needs, a trigger, a permission or a secret, while the kept choices cover what repos actually set.
- A stamp written at build time pins without the network, so `okf init --check` runs offline in CI.

## Links

- [Issue #208][#208], which added the dashboard's caller and `--dashboard`
- [Issue #438][#438], which added the dashboard's boxes, and what its caller needs for them
- [Issue #374][#374], which asked for the callers, with the owner's calls on where they live, which flag writes which, and the check caller's `okf-version`
- [jj-kit#112][jj-kit#112], which adopts the sign-off setup with callers from `okf init`
- [Issue #475][#475], which let a repo keep only the callers
- [What `okf init` writes, and how it keeps the agent block current](init.md)
- [How okf dashboard lists the records to verify](dashboard.md)
- [How okf-check.yml shows drafts on a pull request](review-comments.md)
- [How a record is signed off from GitHub](sign-off-from-github.md)
- [How okf-tools pins its actions](action-pins.md)

[^init-workflows]: `src/init-workflows.ts`, which plans, writes and checks the callers.

[^workflow-callers]: `src/workflow-callers.ts`, which reads a caller back into the repo's choices and renders it.

[^caller-file]: `src/caller-file.ts`, which checks one caller, and says why one can't be refreshed and which inputs were dropped.

[^dashboard-caller]: `src/dashboard-caller.ts`, the dashboard caller's triggers, written for its branches.

[^reusable-workflows]: `src/reusable-workflows.ts`, the inputs, permissions and secrets of okf-tools' reusable workflows.

[^init-check]: `src/init-check.ts`, `okf init --check`.

[^options-init]: `src/options/init.ts`, `--workflows`, `--sign-off-environment` and `--dashboard`.

[^other-callers]: `src/other-callers.ts`, which finds and names the other workflow files that call a reusable workflow.

[^release-stamp]: `src/release-stamp.ts`, which reads the stamp.

[^release-stamp-script]: `scripts/release-stamp/stamp.ts`, which decides whether a build is a release and writes the stamp.

[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#374]: https://github.com/jjloneman/okf-tools/issues/374
[#438]: https://github.com/jjloneman/okf-tools/issues/438
[#475]: https://github.com/jjloneman/okf-tools/issues/475
[jj-kit#112]: https://github.com/jjloneman/jj-kit/issues/112
