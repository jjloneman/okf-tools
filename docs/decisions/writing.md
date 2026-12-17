---
type: Decision
title: "How okf-tools words what people read"
description: "Text a person reads, such as --help, output lines, the sign-off comment and the README, follows the rules in docs/writing.md, each with the guideline it comes from, which AGENTS.md links with when to read it; the sign-off comment was reworded by them on 2026-12-12, with one verb, verify, a status heading, a reason on each row, and a box labeled with what it does."
tags:
  - agent-docs
  - comments
  - help
  - output
  - readme
  - style-guide
  - wording
sources:
  - id: sign-off-checkbox
    resource: ../../src/sign-off-checkbox.ts
    title: src/sign-off-checkbox.ts, which writes and reads the box's line
  - id: sign-off-comment-text
    resource: ../../src/sign-off-comment-text.ts
    title: src/sign-off-comment-text.ts, the sign-off comment's text writers
  - id: writing
    resource: ../writing.md
    title: docs/writing.md, the wording rules and their sources
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-15T00:08:44Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T03:55:38Z" }
  - { by: "human:jjloneman", at: "2026-12-15T00:16:23Z" }
---

# How okf-tools words what people read

The wording spike in [#203], on 2026-11-29, rebuilt a draft's review comment from the owner's notes and from published guidelines: NN/g, Baymard, Digital.gov, Google's style guides and Primer. Only one line of it reached `AGENTS.md`, "plain and direct, written for the reader's next action", so the next wording change, the sign-off comment's checkbox in [#332], was written without the rest. The end-to-end run of [#257] on 2026-12-12 showed the comment still said "sign off" where the person types `/okf verify`, called its records "ready", and said the GitHub mobile app couldn't check the box, which it did.

## Decision

As of 2026-12-12:

- **The rules live in `docs/writing.md`**[^writing], each naming the guideline it comes from, and `AGENTS.md`'s code-style line says to read it before writing or changing any text a person reads, as it does for `docs/layout.md` and `docs/workflows.md`.
  - They cover leading with the status, then who acts and why; a cause before its conclusion; the exact cause for the case; one term for one thing; the reader's words; dates in words; bold lead-ins; the goal before the action; and how a checkbox is labeled.
  - **Rejected:** the rules in `AGENTS.md` itself, which every agent reads on every task, while most tasks change no text a person reads, and `AGENTS.md` stays under 24 KiB (see [How AGENTS.md stays under 24 KiB](agent-docs.md)).
  - **Rejected:** a root `DESIGN.md`, a name used for visual design systems; no agent loads it on its own, so it would need a link from `AGENTS.md` anyway.
  - **Rejected:** an `@` import from `CLAUDE.md`, which loads the file into every Claude session and reaches no other agent.
  - **Rejected:** the rules left in [#203]'s comments, where the next change didn't find them.
- **The sign-off comment was reworded by them**[^sign-off-comment-text][^sign-off-checkbox], from eight layouts a Fable subagent wrote after reading the sources and three of the main session's, as the owner chose on 2026-12-12 (see [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md)):
  - **one verb, "verify"**, the word the person posts and the key the record gains, defined once in the comment: "Verifying says you read it and it's right". The command, the `✍️ Sign off` workflow and `okf sign-off` keep their names.
    - **Rejected:** "sign off", which the comment's commands and the record's `verified` key don't use, and which git's `Signed-off-by` uses for another act.
    - **Rejected:** "approve", which reads as a pull request review's approval.
  - **a status heading, "1 draft to verify"**, then who must verify, and that the `⏳ OKF drafts` check fails until then.
  - **no "ready"**: each row starts "not verified", with its reason: new in this pull request, edited in this pull request, or changed since its signer, named by its actor, verified it on a date, the long why folded under that last one.
  - **the box after the rows, labeled `Verify every draft marked "not verified"`**, which points at the rows' own words, since its line is matched word for word and can't hold a count.
    - As of [#378], it's labeled `Verify every record marked "not verified" or "verify again"`, still the rows' own words, since the box also signs a record whose row says "verify again", which is no draft.
    - **Rejected:** a label starting "Check to…", which explains the box, and "waiting drafts", a larger set than the box verifies.
    - **Rejected:** a first-person label, "I read each draft… and I verify it", the hardest to check by mistake but two lines on a phone.
    - **Rejected:** the box first, which invites checking before reading the rows.
  - **Rejected:** a minimal comment with its steps folded, which hides what the box does before it commits, and an `IMPORTANT` alert, loud on every pull request.
- **The rest of the text is held to the rules when it next changes**, not reworded all at once.

## Why

- A rule a person or agent never reads can't be followed; [#332]'s wording shows it.
- The sources agree on the few things a person needs from a comment on their pull request: what is going on, what to do, and why.
- One term per act matters most where the person acts: they post `/okf verify` and the record gains `verified`, so the comment says "verify".

## Consequences

- Every change to `--help`, output, the sign-off comment or the README reads `docs/writing.md` first, and a reviewer holds the change to it.
- The new label breaks the box on a comment written by an older okf-tools, which keeps its trust but starts no job until the next OKF check rewrites it; and on the pull request that changes the label, the box starts no job until it merges, since `main`'s `okf-sign-off.yml` still matches the old label, so that pull request is verified in a terminal.
- `docs/writing.md`'s sources were read on 2026-12-12; a guideline that moves keeps its rule here until someone re-reads it.

## Links

- [#203] — the wording spike for a draft's review comment, which gathered the sources on 2026-11-29.
- [#257] — the end-to-end sign-off on a scratch pull request, whose run on 2026-12-12 led to the rules and the rewording.
- [#332] — the sign-off comment's checkbox, worded before the rules were written down.
- [#378] — the box's label, widened to the records it signs again.

[^sign-off-checkbox]: `src/sign-off-checkbox.ts`, which writes and reads the box's line.

[^sign-off-comment-text]: `src/sign-off-comment-text.ts`, the sign-off comment's text writers.

[^writing]: `docs/writing.md`, the wording rules and their sources.

[#203]: https://github.com/jjloneman/okf-tools/issues/203
[#257]: https://github.com/jjloneman/okf-tools/issues/257
[#332]: https://github.com/jjloneman/okf-tools/issues/332
[#378]: https://github.com/jjloneman/okf-tools/issues/378
