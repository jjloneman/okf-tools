---
type: Decision
title: "Who verifies a record"
description: "Verification is the person's call, but not only a terminal prompt may record it; an agent verifies with `--yes` when the person asks, naming the files and signing as the person."
tags:
  - actors
  - agents
  - guidance
  - okf-verify
  - safety
  - selection
  - verification
sources:
  - id: bin
    resource: ../../src/bin.ts
    title: src/bin.ts, the okf-verify entry
  - id: cli-verify
    resource: ../../src/cli/verify.ts
    title: src/cli/verify.ts, the verify command's runner
  - id: guide
    resource: ../../src/guide.ts
    title: src/guide.ts, the okf guide text and record rules
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: options-verify
    resource: ../../src/options/verify.ts
    title: src/options/verify.ts, the verify command's flags and usage
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T00:01:37Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:31:39Z" }
  - { by: "human:jjloneman", at: "2026-12-25T06:06:04Z" }
---

# Who verifies a record

A `verified` entry says who or what confirmed a record: a `human:` actor's earns the human-reviewed tier, and a process's, such as a nightly check, only the machine-confirmed one[^okf-spec]. In this repo a sign-off is the person's, so the `human:` entry is the one that matters. The question is who may write it: only a person at a terminal prompt, or an agent too.

## Decision

As of 2026-11-11, from `src/bin.ts`[^bin], `src/cli.ts` (since [#222], `src/cli/verify.ts`[^cli-verify]), `src/options.ts` (since [#200], `src/options/verify.ts`[^options-verify]), and the README:

- **Verification is the person's call; how it's recorded is not restricted.**
  - The interactive mode, the default, prompts in a terminal and refuses to start without one on both stdin and stdout.
  - The non-interactive mode (`--yes`) records the same sign-off with no prompts, so an agent or a workflow can run it.
- **What an agent should do** is guidance, not a check the tool enforces. As of 2026-11-25 it's written in `src/guide.ts`[^guide], which `okf guide` prints and `okf verify --help` points at. The block `okf init` writes into a repo's `AGENTS.md`, which the README's Agents section quotes, holds its core, as of 2026-12-15 in words of its own ([#476]): never add or change `verified`, and verify only when the person asks, naming the records they approved (see [What `okf guide` prints](guide.md)). This repo's AGENTS.md states it for this repo too:
  - don't verify a record unless the person asks; drafting, editing, and regenerating a record never imply a sign-off;
  - name the files the person approved, rather than passing `--changed`, unless they asked for every changed record;
  - sign as the person (the configured `okf.verifiedBy`), since the approval is theirs.
- **A repo that wants a stricter rule** says so in its own agent instructions.

## Why

- Much OKF authoring now happens in a chat with a coding agent: the owner edits a record with the agent until it meets their bar, then tells the agent it's verified. Making them leave the chat for a terminal prompt adds a step without adding review.
- safe-fns' original script had no way to skip its prompts, which is what kept `verified` a human act there; this package drops that rule in favor of the guidance above (decided in issue [#1], 2026-11).
- `--yes` alone does nothing (see [What `--yes` verifies](yes-selection.md)), so the tool can't verify everything by accident even when an agent runs it.

## Consequences

- An agent that verifies unasked is breaking documented guidance, not working around a guard; the guidance lives where agents read it.
- A GitHub Actions run signs off for the person who asked with `okf sign-off`, which makes the sign-off `okf verify --yes --by <actor>` makes, with its refusals, in memory, and commits it through GitHub's API with no checkout, as [#227] settled (see [How a record is signed off from GitHub](sign-off-from-github.md)).

## Links

- [#1] — extracting okf:verify into this package, where this was decided.
- [#200], which split `src/options.ts` by command
- [#222], which split `src/cli.ts` by command
- [#227] — the sign-off from GitHub made in memory and committed through GitHub's API, no longer through `okf verify` itself.
- [#476], which gave the block `okf init` writes words of its own

[^okf-spec]: OKF v0.3 §5.2's `verified` events, by a person or a process, and §5.3's trust tiers derive from the current `verified` events: unverified, machine-confirmed, or human-reviewed.

[^bin]: `src/bin.ts`, the `okf-verify` entry.

[^guide]: `src/guide.ts`, the `okf guide` text and record rules.

[^options-verify]: `src/options/verify.ts`, the verify command's flags and usage.

[^cli-verify]: `src/cli/verify.ts`, the verify command's runner.

[#1]: https://github.com/jjloneman/okf-tools/issues/1
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#222]: https://github.com/jjloneman/okf-tools/issues/222
[#227]: https://github.com/jjloneman/okf-tools/issues/227
[#476]: https://github.com/jjloneman/okf-tools/issues/476
