---
type: Decision
title: "Which repo files a decision record cites in sources"
description: "Each decision record cites in sources the code and config files it was written from, relative to its folder, so okf check's T007 notes when one changes; files every release or most features touch, package.json, src/options/index.ts, src/cli.ts, src/check.ts, README.md and AGENTS.md, are left out."
tags:
  - agents
  - change-detection
  - ci
  - okf-check
  - sources
  - staleness
sources:
  - id: ci-workflow
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, the CI workflow
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: source-rules
    resource: ../../src/source-rules.ts
    title: src/source-rules.ts, the rules on a record's sources
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2027-01-01T05:40:27Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:16:23Z" }
  - { by: "human:jjloneman", at: "2026-12-28T16:37:44Z" }
  - { by: "human:jjloneman", at: "2027-01-01T06:09:21Z" }
---

# Which repo files a decision record cites in sources

Each record in this bundle named the files it was written from only in prose ("As of …, from `src/init.ts`, …"), which `okf check` can't read, so a record drifted from the code unnoticed until someone re-read it. `T007 source-changed` notes when a file a record cites in `sources` changes after the record was written or signed off, and `T008 source-gone` fails when it's gone.[^source-rules]

## Decision

As of 2026-11-26:

- **Each record cites in `sources` the code and config files it was written from**, with `resource` relative to the record's folder (`../../src/git.ts`), and a footnote keyed to the source's `id` on the claim it supports.
  - A folder is cited only when the record covers all of it; `library.md` and `writes.md` cite the files in `src/frontmatter/` they rest on, since the folder's history includes its tests.
  - **Rejected:** keeping the prose "from" lines alone, which no rule reads.
- **Files that nearly every change touches are left out:**
  - `package.json`, which every version PR and dependency bump edits; CI runs `okf check --strict` on every PR, so the version PR, which touches no record, would fail.[^ci-workflow]
  - `src/options.ts` and `src/cli.ts`, which nearly every feature edits; nine and six records cited them, so most PRs would have had to re-stamp up to nine signed-off records.
    - As of 2026-11-30, `src/options.ts` is split by command ([#200]), so `src/options/index.ts`, the command list every new command edits, is left out in its place; a command's own `src/options/<command>.ts` changes with that command's flags, and with those of the commands that share them, such as `okf check`'s formats from `status.ts`, so a record may cite it.
    - As of 2026-12-02, `src/cli.ts` is split by command too ([#222]): it keeps only `run`'s dispatch, which every new command edits, so it stays out; a command's own runner, `src/cli/<command>.ts`, changes with that command alone, and `src/cli/context.ts` only when how the runners resolve the repo, config, and bundles changes, so a record may cite either.
  - `src/check.ts`, which nearly every `okf check` feature edits: as of 2026-11-28, 13 of the 79 commits on `main` since 2026-11-20 changed it, and four records cited it, so most of those PRs re-stamped them for it alone ([#156]).
    - Each claim moved to the narrower file it comes from, such as `src/source-rules.ts`'s `readStamp` for how a re-stamp is read; a claim only `src/check.ts` holds, such as how it lists a bundle's files, names it in prose without a footnote.
    - How `T007` reads a record's history moved out of `src/check.ts` to `src/check-history.ts` and `src/restamp-commits.ts` ([#192]), so `trust-rules.md` cites them.
    - **Rejected:** keeping it cited, since a record's footnotes on it covered a handful of its claims, while the file changes with every new rule.
  - `README.md` and `AGENTS.md`, which change in most PRs.
  - **Rejected:** citing them anyway, which would teach a reviewer to re-stamp records without re-reading them.
- **A file several records cite stays cited**, such as `src/config.ts` and `src/repo.ts` (four records each): a PR that changes one re-stamps the records citing it, and the owner signs them off again, which is the drift check doing its job.
- **A cited repo file is outside the bundle root, and okf-tools checks it on disk anyway**, as of 2026-12-14, a deliberate difference from OKF v0.3 §6, which calls such a path external and says a consumer must not read it from the local file system[^okf-spec]:
  - `okf check` is the repo's own tool, checking records against the code beside them, not a consumer reading a bundle it was handed;
  - `T007` reads a cited file's text from git objects, never from disk, but asks git whether the working tree has uncommitted changes to it;
  - `T008` tests whether the path exists in the working tree[^source-rules];
  - a consumer that follows §6 gets the path and title and reads nothing behind them.
  - **Rejected:** testing existence against git's index or `HEAD` instead of the working tree, which would change what `T008` reports for a delete or an add not yet committed, a behavior change outside [#389]'s docs-only scope.
- **The okf-record skill says to cite a record's repo files**, and this repo's AGENTS.md states the rule with the files it leaves out; `okf guide`'s rules carry it in [#135].

## Why

- A warning when the code moves catches drift when it happens, in CI and the pre-commit hook, rather than at the next review: [#124]'s review found 5 of 24 drafts had drifted within a day.
- `T007` works at file level, so a change that leaves a record true is still noted; leaving out the files nearly every change touches keeps those notices rare enough to be read.
  - As of 2026-12-02, a cited JavaScript or TypeScript file whose change since the record's newest re-stamp or sign-off is only to where its named imports come from doesn't warn ([#225]), so a file stays cited when a module move would change its imports, as [#200]'s did for nine cited files, re-stamping 15 records.
    - As of 2026-12-10, a change to its layout alone doesn't warn either ([#311]), so a formatter's change keeps a record signed off, as long as each line break between two tokens stays (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - As of 2026-12-03, a cited file git renamed with no change doesn't send the record back for sign-off either ([#242]): `T008` names the new path, and `okf format` cites it there, keeping `generated` and `status`, so a file stays cited when it may be renamed.
  - As of 2026-12-14, a cited JavaScript or TypeScript module a split moved declarations out of doesn't send the record back for sign-off either, once the record cites the modules its code went to ([#428]): `T007` and `T008` name them, and which one a claim rests on is the author's call, so a module stays cited when it may be split (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - As of 2027-01-01, a cited workflow whose only change is an action's pin moved within its major version doesn't send the record back for sign-off either ([#577]), so a workflow stays cited when Renovate bumps its actions every week (see [How okf check judges whether a sign-off still holds](trust-rules.md)).

## Links

- [#124], whose review found drafts that had drifted from their code
- [#133]
- [#135], which put the rule in `okf guide`'s rules
- [#156], which left `src/check.ts` out
- [#192], which moved `T007`'s history reading out of it
- [#200], which split `src/options.ts` by command
- [#222], which split `src/cli.ts` by command
- [#225], which stopped `T007` warning when only where a file's named imports come from changed
- [#242], which followed a cited file git renamed with no change
- [#311], which stopped `T007` warning when only a module's layout changed
- [#389], whose v0.3 doc audit squared citing repo files with §6
- [#428], which kept a sign-off when `sources` follow a module split
- [#577], which stopped `T007` noting an action's pin moved within its major version
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [Which skills okf-tools ships, and how okf init installs them](skills.md)

[^source-rules]: `src/source-rules.ts`, the rules on a record's sources.

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^okf-spec]: OKF v0.3 §6: a value that resolves outside the bundle root is external, and a consumer must not read it from the local file system.

[#124]: https://github.com/jjloneman/okf-tools/issues/124
[#133]: https://github.com/jjloneman/okf-tools/issues/133
[#135]: https://github.com/jjloneman/okf-tools/issues/135
[#156]: https://github.com/jjloneman/okf-tools/issues/156
[#192]: https://github.com/jjloneman/okf-tools/issues/192
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#222]: https://github.com/jjloneman/okf-tools/issues/222
[#225]: https://github.com/jjloneman/okf-tools/issues/225
[#242]: https://github.com/jjloneman/okf-tools/issues/242
[#311]: https://github.com/jjloneman/okf-tools/issues/311
[#389]: https://github.com/jjloneman/okf-tools/issues/389
[#428]: https://github.com/jjloneman/okf-tools/issues/428
[#577]: https://github.com/jjloneman/okf-tools/issues/577
