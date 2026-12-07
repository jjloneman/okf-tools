---
type: Decision
title: What a record counts as changed against
description: The branch diff against `origin/HEAD`, else `origin/main`, else the local `main`, plus whatever `git status` reports, untracked files included; if the diff can't be read, uncommitted changes alone.
tags:
  - branches
  - change-detection
  - exit-codes
  - git
  - okf-check
  - okf-verify
  - paths
  - selection
sources:
  - id: git
    resource: ../../src/git.ts
    title: src/git.ts, running git, its config and base ref, and commits
  - id: git-paths
    resource: ../../src/git-paths.ts
    title: src/git-paths.ts, the working tree and index reads
status: draft
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-07T17:26:38Z }
verified: { by: human:jjloneman, at: 2026-12-03T04:50:12Z }
x-okf-restamp-reason: src/git.ts's describeGitFailure now names the signal or exit status when git printed nothing; the record still holds
---

# What a record counts as changed against

The interactive checklist opens on the records changed on the branch, and `--yes --changed` verifies them. Both need a base to diff against, and safe-fns' original script hard-coded `main`.

## Decision

As of 2026-11-11, from `readBaseRef` in `src/git.ts`[^git] and `listChangedPaths` in `src/git-paths.ts`[^git-paths]:

- **The base ref, first match wins:**
  1. `origin/HEAD`, the remote's default branch;
  2. `origin/main`;
  3. the local `main`.
- **A changed record** is one under a bundle that is either:
  - in `git diff <base>...HEAD`, the changes since the branch left the base;
  - or reported by `git status`, staged, unstaged, or untracked.
- **When the diff can't be read**, such as a base that doesn't exist, the run says so and uses uncommitted changes only, rather than failing.
- **When `git status` fails**, such as on a corrupt index, the run fails with exit `1`, naming the bundles and git's message, since the uncommitted records it would miss are the ones most often verified (as of 2026-11-25, issue [#34]).
- **Every git path is literal** (`--literal-pathspecs`), so a record named `[ab].md` matches only itself.

## Why

- **A remote-tracking ref before a local branch:** a fresh clone may not have a local `main`, and an existing one may be behind, which would list records already merged.
- **`origin/main` as the second choice:** `git clone` sets `origin/HEAD`, but `git remote add` doesn't, so a repo that gained its remote later still diffs against the remote.
- **The three-dot diff** compares against the merge base, so commits that landed on the base after the branch started don't show up as this branch's changes.
- **`git status` too,** since a record drafted but not yet committed is the most common one to verify.

## Consequences

- A repo whose default branch isn't `main` works once `origin/HEAD` is set (`git remote set-head origin --auto`).

## Links

- [#34] — returning an outcome instead of throwing when a file or git call fails.

[^git]: `src/git.ts`, running git, its config and base ref, and commits.

[^git-paths]: `src/git-paths.ts`, the working tree and index reads.

[#34]: https://github.com/jjloneman/okf-tools/issues/34
