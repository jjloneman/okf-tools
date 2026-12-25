---
type: Decision
title: "Which files in a bundle are records"
description: "A record is what OKF v0.3 §3.2 calls a concept: an `.md` file at any depth under a configured bundle whose frontmatter has a non-empty `type`, other than `index.md` and `log.md` at every level, anything under a name starting with `.`, and the paths `okf.exclude` matches; a bundle inside another counts each record once, and a symlink to a folder is never followed."
tags:
  - bundles
  - config
  - dependencies
  - git
  - globs
  - node
  - paths
  - selection
  - spec
  - symlinks
sources:
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which reads the okf settings out of okf.config.json or package.json
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: record-text
    resource: ../../src/record-text.ts
    title: src/record-text.ts, the checks on a record's text before it's listed
  - id: repo
    resource: ../../src/repo.ts
    title: src/repo.ts, loading records
  - id: repo-paths
    resource: ../../src/repo-paths.ts
    title: src/repo-paths.ts, resolving bundles and record paths
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-19T02:05:33Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T05:49:50Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:21:31Z" }
  - { by: "human:jjloneman", at: "2026-12-25T06:06:04Z" }
---

# Which files in a bundle are records

A bundle may hold subdirectories, and reserves `index.md` and `log.md` at every level[^okf-spec]; a bundle inside a repo often holds Markdown that isn't a record too, such as a `README.md`.

## Decision

As of 2026-11-25, from `src/repo.ts`[^repo], `src/repo-paths.ts`[^repo-paths], and `src/config.ts`[^config]:

- **A record is any `.md` file at any depth under a configured bundle**, both when the bundle is listed and when a path is named or found by `--changed`.
  - **Rejected:** only the files directly inside a bundle, as before, since a bundle that groups its records in folders had none of them offered.
  - As of 2026-12-14, only what OKF v0.3 §3.2 calls a concept is a record[^okf-spec], one test shared by every command that lists or names records, `okf status`, `okf tags`, `okf index`, `okf verify` and its `--revoke`, `okf touch`, `okf mv`, `okf deprecate`, `okf diff` and `okf sign-off`, from `src/record-text.ts`[^record-text] and `src/repo-paths.ts`[^repo-paths] ([#381]):
    - a file with no frontmatter block, or whose frontmatter has no `type` or an empty one, isn't a record: a listing skips it, and a command that names it refuses it, saying which, while `okf status` lists a named one under Skipped;
    - frontmatter that isn't a mapping is reported as invalid, as invalid YAML is, since `okf check` reports it as `E002` rather than as no concept;
    - a path under a file or folder whose name starts with `.` below its bundle isn't a record, and `okf new` and `okf mv` refuse to write one there;
    - `okf check` reads `type` the same way, and keeps warning about such a file as `W120`, as §3.2 asks validators to.
    - **Rejected:** keeping any `.md` with a frontmatter block as a record, as before, since `okf check` already skipped the rest, so a file it never checked could be listed, indexed and signed off.
- **`index.md` and `log.md` are never records, at any level.**
- **`okf.exclude` lists globs, relative to the repo root, of paths that aren't records.**
  - A path is excluded when it, or a folder above it, matches one, so `docs/decisions/drafts` excludes that folder without a `/**`, and an excluded folder isn't read at all.
  - `*` matches dot files too, so a glob matches what it spells.
  - A record named on the command line that a glob matches is refused as excluded, rather than as not a record.
  - It has no flag, and applies to `--bundle` too.
  - **Rejected:** leaving out every file git ignores instead of only its folders, since a record can be ignored on purpose and still signed with `--no-commit`, and a README is usually committed.
- **Globs are matched with [picomatch](https://github.com/micromatch/picomatch)**, a runtime dependency with no dependencies of its own.
  - **Rejected:** Node's `path.matchesGlob`, which only Node 22.5 and later has, while `engines` accepts any Node 22.
- **A bundle inside another counts each record once**, listed under the first configured bundle that holds it; records are listed in bundle order, then by path.
- **A folder git ignores, such as `node_modules`, or an untracked one holding only ignored files, is never read, nor `.git` or a folder holding one**, a submodule or another clone, since this repo's git can't commit its files.
  - A file git ignores in a folder git reads is still read, as before, so an ignored record is still offered and refused when it's committed.
- **`okf.exclude` refuses a glob that starts with `!` or `/`, or ends with `/`**, though an extglob such as `!(drafts)` is allowed, since those gitignore habits would match nothing, or, for `!`, every bundle.
- **The commit's scope is the bundle's folder name**, whichever of its folders the records are in.
- **A symlink to a folder is never followed**, so a link can't loop or reach outside the bundle; a symlink to a file is still listed, for the run to refuse it (see [How okf-verify writes and commits records](writes.md)).

## Why

- The spec lets a bundle organize records into subdirectories, each with its own `index.md` and `log.md`[^okf-spec].
- A repo that keeps its bundle beside other docs needs a way to say which Markdown isn't a record, or every run reports those files as skipped or refused.
- Listing a record twice when one bundle holds another would offer it twice, and sign it twice in one commit.

## Consequences

- A repo that configured a parent folder as a bundle now sees the records in its subfolders too; the changeset says so.
- The commit message and the interactive checklist still name each record by its file name, so two records with one name in different folders read alike there.

## Links

- [#42] — reading bundles recursively, reserving `log.md`, and adding `okf.exclude`.
- [#381] — counting only what §3.2 calls a concept as a record, in every command.

[^okf-spec]: OKF v0.3 §3, the bundle layout, §3.1, the reserved file names, §3.2, which files are concepts and which aren't part of the bundle, and §9, `log.md` at any level of the hierarchy.

[^record-text]: `src/record-text.ts`, the checks on a record's text before it's listed.

[^repo]: `src/repo.ts`, loading records.

[^repo-paths]: `src/repo-paths.ts`, resolving bundles and record paths.

[^config]: `src/config.ts`, which reads the okf settings out of `okf.config.json` or the `okf` key of `package.json`, once `src/config-files.ts` has read both files.

[#42]: https://github.com/jjloneman/okf-tools/issues/42
[#381]: https://github.com/jjloneman/okf-tools/issues/381
