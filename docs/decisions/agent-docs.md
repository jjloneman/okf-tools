---
type: Decision
title: "How AGENTS.md stays under 24 KiB"
description: "AGENTS.md keeps only what an agent needs on every task, under 24 KiB in bytes with any nested AGENTS.md, which jj-kit's `jj-kit-agents-size` enforces in `pnpm check` and CI; the file layout moved word for word to docs/layout.md, and each workflow's details and rules to docs/workflows.md, each linked with when to read it."
tags:
  - agent-docs
  - agents
  - ci
  - file-size
  - jj-kit
  - scripts
sources:
  - id: ci-workflow
    resource: ../../.github/workflows/ci.yml
    title: .github/workflows/ci.yml, the CI workflow
  - id: codex-agents-md
    resource: https://learn.chatgpt.com/docs/agent-configuration/agents-md
    title: OpenAI, Custom instructions with AGENTS.md (Codex)
  - id: jj-kit-agents-size
    resource: https://github.com/jjloneman/jj-kit/blob/be7283aba64ce4142891320c25c97965b8f1fa63/packages/agents-size/README.md
    title: jj-kit, the jj-kit-agents-size command at 0.1.0
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-15T06:57:06Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-10T15:53:51Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
---

# How AGENTS.md stays under 24 KiB

`AGENTS.md` had grown to 69,777 bytes by 2026-12-09, most of it a line for nearly every file in the repo, past the 32 KiB at which Codex stops reading `AGENTS.md` files[^codex-agents-md], so everything after that point was silently lost to it.

## Decision

As of 2026-12-09, and as of 2026-12-15 for the size check:

- **`AGENTS.md` keeps only what an agent needs on every task:** the verify command's rules, code style, commits, testing, the pre-commit checks, the CI rules every change meets, the spec pin's and the product review's rules, the dependency moratorium, changesets, records, references and deleting things, with one line per folder.
- **What one area needs moved, word for word, to a doc `AGENTS.md` links, with when to read it:**
  - `docs/layout.md`: every command and every file, with the rules that come with some, such as the line a new command adds in `src/cli.ts`; its lines for the files a change touches are read before making it, and updated in the same PR when a file is added, moved, renamed, split or removed, or its job changes.
  - `docs/workflows.md`: what each GitHub Actions workflow does and the rules for changing it, the spec watch's and product review's details, and the release flow; read before changing a workflow, the spec pin, a product review or a release.
  - **Rejected:** a doc comment at the top of each file, closest to the code, but it would edit about a hundred source files, and every record citing one would then need a re-stamp and a new sign-off, for no change in behavior.
  - **Rejected:** decision records, which say why, not where a file lives, and cover few files.
  - **Rejected:** a nested `AGENTS.md` under `src/`, which Codex counts in the same budget.
  - **Rejected:** rewording to fit, which risks changing a rule.
- **`pnpm agents:size` fails once `AGENTS.md`, with the nested ones on the way down to any folder, reaches 24 KiB in bytes**, leaving 8 KiB below Codex's default limit.
  - It runs `jj-kit-agents-size --nested --combined-budget 24576`, from `@jjloneman/jj-kit-agents-size`[^jj-kit-agents-size], which replaced a test of this repo's own in [#458] (see [How okf-tools takes its tooling from jj-kit](shared-tooling.md)).
  - It counts bytes, not characters, since emoji take three or four bytes each.
  - It sums one chain at a time, since Codex adds the `AGENTS.md` files from the repo root down to the working folder into one budget[^codex-agents-md]; the test summed every file, so two sibling folders' files counted together, though no session reads both. With one `AGENTS.md`, as of 2026-12-15, the two agree.
  - It counts an `AGENTS.md` git doesn't track yet, and fails when the root one is missing.
  - CI's `🧹 Lint & format` job runs it, so a PR past the limit fails[^ci-workflow], and `pnpm check` runs it after the formatters; `pnpm test` no longer does.
  - **Rejected:** `jj-kit-agents-size` without `--nested`, which would leave a nested `AGENTS.md` uncounted, or with its default combined budget of 32 KiB, which leaves no room below Codex's limit.
  - **Rejected**, while the check was this repo's own: a script with its own entry, which would add code under the 100% coverage gate for what one test checked.
  - **Rejected:** keeping the test beside it, a second copy of one rule, only to sum siblings.

## Why

- Codex's cut is silent, so a rule past it is one an agent never sees, and nothing says so.
- Claude Code loads `AGENTS.md` through `CLAUDE.md`'s import, so the links and their "read before" lines are how it finds the moved text too.
- Moving text word for word, rather than rewording it, keeps every rule as it was written, and the PR could check that each old line landed in exactly one place.

## Consequences

- An agent reads `docs/layout.md` or `docs/workflows.md` before the task that needs it, instead of finding everything in one file.
- A PR that adds, moves or removes a file updates `docs/layout.md`, as it used to update `AGENTS.md`.
- A PR that would push `AGENTS.md` past the limit moves text out rather than raising the limit.

## Links

- [#293] — the issue that set the limit and moved the text.
- [#246] — the issue whose run found `AGENTS.md` past the limit.
- [#458] — the issue that moved the size check to jj-kit's command.

[^codex-agents-md]: OpenAI's docs for Codex: it combines `AGENTS.md` files from the repo root down to the working folder, up to `project_doc_max_bytes`, 32 KiB by default.

[^ci-workflow]: `.github/workflows/ci.yml`, the CI workflow.

[^jj-kit-agents-size]: The package's README says what the command counts, its options and its exit codes.

[#246]: https://github.com/jjloneman/okf-tools/issues/246
[#293]: https://github.com/jjloneman/okf-tools/issues/293
[#458]: https://github.com/jjloneman/okf-tools/issues/458
