---
type: Decision
title: "How okf migrate moves a bundle to OKF v0.3"
description: "`okf migrate` declares v0.3 in the root `index.md`, fills a missing `title` and `description`, and rewrites each bare path that names a file only from the bundle root to the relative path v0.3 reads, by position; it never touches `generated` or `verified`, refuses a bundle whose paths are ambiguous, and is a dry run unless `--write`."
tags:
  - exit-codes
  - frontmatter
  - links
  - markdown
  - okf-migrate
  - paths
  - refusals
  - safety
  - spec
  - timestamps
  - verification
sources:
  - id: migrate
    resource: ../../src/migrate.ts
    title: src/migrate.ts, the okf migrate command
  - id: migrate-edits
    resource: ../../src/migrate-edits.ts
    title: src/migrate-edits.ts, the edits by position and the meaning check
  - id: migrate-index
    resource: ../../src/migrate-index.ts
    title: src/migrate-index.ts, the plan for a bundle's root index.md
  - id: migrate-paths
    resource: ../../src/migrate-paths.ts
    title: src/migrate-paths.ts, the rewrite of a record's bare paths
  - id: migrate-plan
    resource: ../../src/migrate-plan.ts
    title: src/migrate-plan.ts, the plan for one bundle's migration
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: okf-spec-v02
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/0b87c52c6ef999286c745e19998fdfcd03d5dbee/SPEC.md
    title: Open Knowledge Format specification, v0.2
  - id: options-migrate
    resource: ../../src/options/migrate.ts
    title: src/options/migrate.ts, okf migrate's flags and usage
  - id: text-diff
    resource: ../../src/text-diff.ts
    title: src/text-diff.ts, the diffs a preview prints
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-15T00:13:33Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T22:46:12Z" }
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:09:31Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:12:56Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:20:07Z" }
---

# How okf migrate moves a bundle to OKF v0.3

OKF v0.3 reads a path without a leading `/` from the folder of the file that holds it[^okf-spec], where v0.2's examples wrote path fields such as `references/attesters/revenue.py` from the bundle root[^okf-spec-v02]. Bumping `okf_version` alone would quietly change what those paths name, across many bundles, so the migration is a tested command rather than hand edits.

## Decision

As of 2026-11-25, from `src/migrate-plan.ts`[^migrate-plan] (since [#218], with `src/migrate-index.ts`[^migrate-index], `src/migrate-paths.ts`[^migrate-paths] and `src/migrate-edits.ts`[^migrate-edits]), `src/migrate.ts`[^migrate], `src/options.ts` (since [#200], `src/options/migrate.ts`[^options-migrate]), and issue [#59]:

- **A bare path that names a file only from the bundle root is rewritten**, in the same step as the version bump, to the shortest relative path that names the same file from its own folder.
  - It covers the path fields v0.3 lists[^okf-spec] and every Markdown link and link reference in a record's body, and in every other Markdown file in a subfolder that git doesn't ignore, such as a folder's `index.md` or `log.md`; a URL, a `/` path, a bare fragment, and a path opening with `./` or `../` read the same under both rules and are never touched, nor is a footnote or anything in fenced or inline code. A path's own `#fragment` or `?query` is kept.
  - v0.2's own text already read a bare Markdown link from its file[^okf-spec-v02], so a body link is rewritten only when it names nothing from its folder but a file from the root: a repair, never a change of meaning under v0.2's text. A link that names a file from its folder is kept, whatever the root holds.
  - As of [#404], indented code is code, and a line that only looks like a link reference definition inside a paragraph is text, both left alone, read as CommonMark reads them, as `okf mv` and `okf check`'s trivial-edit reading do (see [How okf check judges whether a sign-off still holds](trust-rules.md)), and as `okf check`'s `W115` reads them too.
  - As of [#415], a fence inside a list item or a blockquote, and indented code inside a blockquote, are code too, left alone.
  - **Rejected:** rewriting to a `/` path, which v0.3's examples use for path fields; the issue chose the relative form, which also keeps a bundle readable when it's copied into a subfolder.
  - **Rejected:** relying on v0.3's fallback, which lets a consumer try the root for a path field, never a link, and only in a bundle that declares 0.2 or earlier, or no version[^okf-spec]; declaring 0.3 turns it off.
- **A path field that names one file from the root and another from its own folder refuses the whole bundle**, with both files named, so a person picks; so does no root `index.md` to declare the version in, a declared version newer than 0.3, a file it can't read, and frontmatter whose changed value an anchor or alias shares. A refused bundle changes nothing.
- **`--write` is all or nothing for a bundle**, through the same rollback `okf verify` writes with, and writes the root `index.md` last, so a bundle never declares v0.3 over paths left as they were.
- **A path that names no file under either rule is reported, not changed**, since v0.3 accepts broken links; a value with whitespace in `sources[].resource` is a scope descriptor, not a path, and isn't reported.
- **`generated` and `verified` are never touched.** v0.3 moves `generated.at` only for a meaningful change, not link repair[^okf-spec], so every signed-off record stays signed off.
  - As of [#387], `okf check`'s `T006` reads its link rewrites as a trivial edit too, so a migrated signed-off record passes it (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - **Rejected:** re-stamping `generated` on each rewritten record, which would send every migrated record back for sign-off over edits that change no meaning.
- **The root `index.md` gets `okf_version: "0.3"`, and a missing `title` and `description`** from its first heading and the paragraph right after it, each reported as filled in; with no heading or paragraph, the key is left for a person.
  - As of 2026-12-13, a null or empty `okf_version`, such as `okf_version:` or `~`, declares none, read as 0.2, with the version written in its place, since OKF reads such a value as absent (§11.2) ([#379]); one written as a block scalar, or with a tag, such as `!!null ~`, is still refused, since the edit would keep its tag.
  - A `title` or `description` that's there but null, empty or only whitespace is reported for a person, as an empty one always was.
- **Every edit replaces only the characters it changes, by position**, in the YAML style the value was written in, and the edited frontmatter must parse to the original plus the intended values, or the bundle is refused.
- **v0.1's `timestamp` and `# Citations` are reported, not converted**, since `generated` needs a `by` the record doesn't name.
  - A reader may fall back to either only in a bundle that declares 0.2 or earlier, or no version (§12.1, Appendix B)[^okf-spec], so once `okf migrate` declares 0.3, a record left with either has lost them; the report says so, as of 2026-12-14 ([#389]).
- **A dry run by default**, printing each change as a diff[^text-diff]; `--write` applies it, and `--check` exits `1` while a bundle still needs migrating, for CI.
  - Bundles come from `--bundle`, like every other command, not from positional arguments as the issue sketched.
- **`okf --version`** prints the installed version and `SUPPORTED_SPEC_VERSION`, the OKF version okf-tools follows, which a test keeps equal to `spec/upstream.json`'s `version`.

## Why

- Upstream's `okf-generate` skill also migrates bundles, with an agent's judgment; this is the deterministic, sign-off-preserving path.
- A wrong rewrite is silent: the link still looks fine. Refusing on ambiguity, and keeping every other byte, makes the diff the whole story.

## Consequences

- This repo's own `docs/decisions` moved to v0.3 with it in #132, changing only its root `index.md`; the owner's other bundles are a rollout after.
- Every rewritten path resolves to the same file before and after, which a property test checks over generated bundles.

## Links

- [Issue #200][#200], which split `src/options.ts` by command
- [#59] — the migration, and the v0.3 pin.
- [#132] — migrating this repo's own `docs/decisions`.
- [#379] — a null or empty `okf_version` read as none, as OKF v0.3 §11.2 says.
- [#387] — `T006` passing `okf migrate`'s link rewrites under a sign-off.
- [#218] — the split of `src/migrate-plan.ts` into the root `index.md`'s plan, the path rewrites, and the edits.
- [#404] — indented code, and a definition-shaped line inside a paragraph, left alone, as CommonMark reads them.
- [#389] — the v0.3 doc audit, which squared the v0.1 report and the root fallback with §12.1.
- [#415] — fences inside list items and code inside blockquotes read as code, and `W115` reading links as `okf migrate` does.
- [Which OKF spec okf-tools follows](spec-pin.md) — the pin this follows.

[^okf-spec]: OKF v0.3 §5.2, a trivial edit such as link repair doesn't change `generated.at`; §6 and §6.2, one resolution rule for links and the path fields; §12.1, the root fallback for path fields, and Appendix B's for v0.1's `timestamp` and `# Citations`, both only for bundles that declare 0.2 or earlier, or no version.

[^okf-spec-v02]: OKF v0.2 §6.1, a link is a `/` path or a standard relative one, and §6.3, whose examples point into `references/` from the root.

[^migrate-plan]: `src/migrate-plan.ts`, the plan for one bundle's migration.

[^migrate-index]: `src/migrate-index.ts`, the root `index.md`'s version, title and description.

[^migrate-paths]: `src/migrate-paths.ts`, each bare path in a path field or a link, and its rewrite.

[^migrate-edits]: `src/migrate-edits.ts`, the edits by position, and the check that the frontmatter means only what's intended.

[^migrate]: `src/migrate.ts`, the `okf migrate` command.

[^options-migrate]: `src/options/migrate.ts`, okf migrate's flags and usage.

[^text-diff]: `src/text-diff.ts`, `formatDiff`, the unified diff with no context lines that the plan prints.

[#59]: https://github.com/jjloneman/okf-tools/issues/59
[#132]: https://github.com/jjloneman/okf-tools/issues/132
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#218]: https://github.com/jjloneman/okf-tools/issues/218
[#379]: https://github.com/jjloneman/okf-tools/issues/379
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#389]: https://github.com/jjloneman/okf-tools/issues/389
[#404]: https://github.com/jjloneman/okf-tools/issues/404
[#415]: https://github.com/jjloneman/okf-tools/issues/415
