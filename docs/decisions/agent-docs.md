---
type: Decision
title: How AGENTS.md stays under 24 KiB
description: AGENTS.md keeps only what an agent needs on every task, under 24 KiB in bytes with any nested AGENTS.md, which a test in pnpm test and pnpm check enforces; the file layout moved word for word to docs/layout.md, and each workflow's details and rules to docs/workflows.md, each linked with when to read it.
tags:
  - agent-docs
  - ci
  - scripts
  - testing
sources:
  - id: codex-agents-md
    resource: https://learn.chatgpt.com/docs/agent-configuration/agents-md
    title: OpenAI, Custom instructions with AGENTS.md (Codex)
  - id: size-test
    resource: ../../scripts/agents-size.test.ts
    title: scripts/agents-size.test.ts, the AGENTS.md size check
status: draft
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-10T08:12:36Z }
verified: { by: human:jjloneman, at: 2026-12-10T03:23:38Z }
x-okf-restamp-reason: scripts/agents-size.test.ts changed
---

# How AGENTS.md stays under 24 KiB

`AGENTS.md` had grown to 69,777 bytes by 2026-12-09, most of it a line for nearly every file in the repo, past the 32 KiB at which Codex stops reading `AGENTS.md` files[^codex-agents-md], so everything after that point was silently lost to it.

## Decision

As of 2026-12-09:

- **`AGENTS.md` keeps only what an agent needs on every task:** the verify command's rules, code style, commits, testing, the pre-commit checks, the CI rules every change meets, the spec pin's and the product review's rules, the dependency moratorium, changesets, records, references and deleting things, with one line per folder.
- **What one area needs moved, word for word, to a doc `AGENTS.md` links, with when to read it:**
  - `docs/layout.md`: every command and every file, with the rules that come with some, such as the line a new command adds in `src/cli.ts`; its lines for the files a change touches are read before making it, and updated in the same PR when a file is added, moved, renamed, split or removed, or its job changes.
  - `docs/workflows.md`: what each GitHub Actions workflow does and the rules for changing it, the spec watch's and product review's details, and the release flow; read before changing a workflow, the spec pin, a product review or a release.
  - **Rejected:** a doc comment at the top of each file, closest to the code, but it would edit about a hundred source files, and every record citing one would then need a re-stamp and a new sign-off, for no change in behavior.
  - **Rejected:** decision records, which say why, not where a file lives, and cover few files.
  - **Rejected:** a nested `AGENTS.md` under `src/`, which Codex counts in the same budget.
  - **Rejected:** rewording to fit, which risks changing a rule.
- **A test fails once the `AGENTS.md` files git tracks, those still on disk, reach 24 KiB in bytes, combined**[^size-test], leaving 8 KiB below Codex's default limit.
  - It counts bytes, not characters, since emoji take three or four bytes each.
  - It counts any nested `AGENTS.md`, since Codex adds those from the repo root down to the working folder into the same budget[^codex-agents-md].
  - `pnpm test` runs it, so CI fails a PR past the limit, and `pnpm check` runs it through `pnpm check:agents`, before `pnpm okf:check`, which stays last.
  - **Rejected:** a script with its own entry, which would add code under the 100% coverage gate for what one test checks.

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

[^codex-agents-md]: OpenAI's docs for Codex: it combines `AGENTS.md` files from the repo root down to the working folder, up to `project_doc_max_bytes`, 32 KiB by default.

[^size-test]: `scripts/agents-size.test.ts`, which sums the bytes of every tracked `AGENTS.md` still on disk.

[#246]: https://github.com/jjloneman/okf-tools/issues/246
[#293]: https://github.com/jjloneman/okf-tools/issues/293
