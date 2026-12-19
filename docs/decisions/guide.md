---
type: Decision
title: "What `okf guide` prints, and where the agent rules are written"
description: "`okf guide` prints the record rules, each command with when an agent may run it, and the skills `okf init` installs, as unprefixed Markdown from the installed version; the rules are written in full once, in `src/guide.ts`, and the short `okf init` block, the README and `okf verify --help` point at the guide."
tags:
  - agents
  - exit-codes
  - guidance
  - instructions
  - okf-guide
  - okf-init
  - okf-verify
  - selection
sources:
  - id: agent-block
    resource: ../../src/agent-block.ts
    title: src/agent-block.ts, the agent block's text and markers
  - id: guide
    resource: ../../src/guide.ts
    title: src/guide.ts, the okf guide text and record rules
  - id: options-guide
    resource: ../../src/options/guide.ts
    title: src/options/guide.ts, okf guide's flags and usage
  - id: restamp-exceptions
    resource: ../../src/restamp-exceptions.ts
    title: src/restamp-exceptions.ts, the edits that keep a record's generated and status
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-18T20:30:52Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:31:39Z" }
  - { by: "human:jjloneman", at: "2026-12-16T00:12:53Z" }
  - { by: "human:jjloneman", at: "2026-12-16T01:00:11Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
  - { by: "human:jjloneman", at: "2026-12-19T03:06:53Z" }
---

# What `okf guide` prints, and where the agent rules are written

Guidance copied into a repo goes stale when the package updates, and before `okf guide` the rules for agents were written in three places: the `okf init` block (which the README quotes), the `okf verify --help` text, and this repo's own AGENTS.md. `okf guide` prints the guidance from the installed version, so the rules are written in full only there.

## Decision

As of 2026-11-25, from `src/guide.ts`[^guide], `src/agent-block.ts`[^agent-block], `src/options.ts` (since #200, `src/options/guide.ts`[^options-guide]), `src/cli.ts`, and the README:

- **`okf guide` prints, as Markdown, what the records are, the rules for writing and verifying them, then each command and when an agent may run it.**
  - `okf verify --yes` signs as the configured `okf.verifiedBy`, the person, so an agent never passes `--by` with its own name.
  - Each command's line says when an agent may run it, as of 2026-11-26: the read-only ones (`okf status`, `okf diff`, `okf check`, `okf tags`, `okf index --check`, `okf init --check`, as of 2026-12-15 `okf init --list` ([#469]), `okf migrate` without `--write`, `okf guide`) whenever it likes; the ones that edit records (`okf new`, `okf touch`, `okf format`, `okf index`, `okf deprecate`, and, as of 2026-12-07, `okf mv`) as part of its own change to them; `okf verify --yes`, `okf init`, and `okf migrate --write` only when the person asks; `okf verify` without `--yes` is the person's; and `okf review-comments`, which posts to GitHub, is the reusable workflow's, never an agent's. As of 2026-11-29, `okf merge-driver` is git's to run during a merge, never an agent's, and an agent sets it up only when the person asks. As of 2026-11-30, `okf sign-off` is the reusable `okf-sign-off.yml` workflow's, never an agent's, since the sign-off it makes is the person's. As of 2026-12-03, `okf hook` is Claude Code's to run after an `Edit` or `Write`, never an agent's; an agent adds it only when the person asks, and fixes what it shows before going on ([#215]; see [How okf hook checks a record after Claude Code edits it](claude-hook.md)). As of 2026-12-12, `okf spec`, which only reads the spec's copy, is the agent's to run whenever it likes, and its line says to read a field's section and cite it before reasoning about the field ([#365]; see [How okf-tools ships the spec it follows](vendored-spec.md)). As of 2026-12-15, `okf dashboard`, which writes a GitHub issue, is the reusable `okf-dashboard.yml` workflow's, never an agent's, except with `--dry-run`, which only prints the issue's text ([#208]; see [How okf dashboard lists the records to verify](dashboard.md)). As of 2026-12-18, `okf leave-draft --yes`, which posts `/okf leave-draft` on the pull request as the person, is the agent's only when the person asks, naming the records rather than `all` unless they asked for all, the same rule as `okf verify --yes`, and `okf leave-draft` without `--yes` is the person's ([#510]; see [How okf leave-draft leaves drafts from a terminal](leave-draft-command.md)). As of 2026-12-18, `okf config list`, which writes nothing, is the agent's to run whenever it likes, and `okf config displayNames set` and `remove`, which write a name into the repo for the person, only when the person asks, with the name they gave ([#506]; see [How okf config lists and edits the config](config-command.md)). As of 2026-12-18, its edits of the other settings, `bundles`, `exclude`, `signers`, `drafts`, `style`, `verifiedBy` and `rules`, are the agent's only when the person asks, with the values they gave, and never with its own name or actor in `signers` or `verifiedBy`, which say who signs off ([#509]). As of 2026-12-18, `okf migrate-names` without `--write`, which only prints its changes, is the agent's to run whenever it likes, and `okf migrate-names --write`, which rewrites signers in signed-off records, only when the person asks ([#508]; see [How okf migrate-names moves a signer's name out of their actor](migrate-names.md)).
  - It reads nothing, needs no repo or config, takes no arguments but `--help`, and exits `0`; an argument is a usage error that exits `1`.
  - It ends with each skill `okf init` installs and when to load it, built from the skills' own descriptions (#51); see [Which skills okf-tools ships](skills.md).
- **The guide prints with no `[okf]` prefix,** like `okf status --format json`, so it reads, and pastes, as the Markdown it is. Its `--help` and usage errors are prefixed like any other line.
  - **Rejected:** prefixing every line, which breaks the Markdown an agent reads.
- **The rules are written in full once, as `RECORD_RULES` in `src/guide.ts`, which the guide prints.** As of 2026-12-15 ([#476]), `AGENT_BLOCK` is a short text of its own that points at the guide, where until then it was built from the guide's intro and rules.[^agent-block]
  - The shared text had grown the block to 6,829 bytes, in a file agents load on every task. It took one repo's `AGENTS.md` from 24,281 to 31,110 bytes, close to the 32 KiB at which Codex stops reading.
  - The README's Agents section quotes the block, with a test keeping the two the same.
  - **The edits that keep a record's `generated` and `status` are one list too,** in `src/restamp-exceptions.ts`: the record rules and the `okf-record` skill quote it in the grammar each sentence needs, and the tag rules quote every edit in it but `tags`, so a new exception reaches every copy at once (#166).[^restamp-exceptions]
    - **Rejected:** writing the list out in each sentence, with a test pinning each copy, which let one copy go unchanged when an exception was added.
    - **The builders take only a list with one entry or more,** a non-empty tuple type, so none can build an empty phrase (#183). As of 2026-12-16, the list is built from seven parts, `tags`, the reorders, `stale_after` ([#490]), a `sources` path that follows its file's rename ([#242]), a `sources` entry that follows a module split ([#428]), a `sources` permalink re-pinned to another commit ([#490]), and a trivial edit, formatting, whitespace or link repair, which OKF v0.3 §5.2 says keeps `generated.at` ([#387]), so `tags` stays first and alone, the shape the tag rules' sentence assumes, and that sentence names the reorders as one "a reorder of …" before the rest.[^restamp-exceptions]
      - **Rejected:** keeping the list's type as `tags`, then reorders only, which #183 chose. The rename isn't a reorder, so the type changed, as #183 foresaw, and the tag rules' sentence with it.
      - **Rejected:** refusing an empty list when the phrase is built, since the phrases are module constants, so a refusal would fail every command at import rather than the typecheck.
    - **The tag rules write "A change to `tags` alone" by hand,** with a test that the list's first entry is that `tags`, since the sentence is about tags in a text about tags, and building it from the list would read worse without letting the entry change on its own (#183).
  - **The block keeps inline only the rules an agent must not miss:** stamp through `okf new` and `okf touch`, don't re-stamp a record when only a file it cites changed, never add or change `verified`, verify only when asked, and run `okf check` after an edit. Which edits need no re-stamp, how to choose tags, and each command are the guide's.
    - A test fails when the whole block passes 1,536 bytes, and another when it names a command the guide has no line for.
    - **Its last line says the repo's own rules on a record's `status` and `tags` win over the guide's,** since the guide always re-stamps with `--draft` and asks for 5 to 10 tags. It names only those two, so no repo rule reads as allowing an unasked sign-off.
      - **Rejected:** settings for the draft and tag rules, two more settings for what one sentence settles.
    - **Accepted:** an agent that skips the guide may re-stamp an edit that didn't need it, which costs the person an extra sign-off.
    - **Rejected:** trimming only the re-stamp exceptions, which leaves about 4 KB.
    - It says to run `okf guide` through the repo's package manager, such as `pnpm exec okf guide`, since okf-tools is a dev dependency and `okf` may not be on the path.
    - **Rejected:** a block that only says "run `okf guide`", since an agent can skip running it, and the rule against verifying unasked must reach it anyway.
  - **`okf verify --help` points at `okf guide`,** keeping only the short rule an agent needs before `--yes`: run it only when the person asks, naming the files they approved, and pass `--changed` only when they asked for every changed record.
    - **Rejected:** a fourth copy of the rules in the help text.
  - A test checks that every command `okf --help` lists has a line in the guide, so a new command can't ship without saying when an agent may run it.

## Why

- Printing from the installed version means an agent reads guidance that matches the commands it has, with no copy to refresh.
- One full text keeps the rules from drifting apart, which is what the copies did before; the block repeats only a few, short, and tests tie it to the README and to the guide's commands.

## Links

- [Issue #50][#50]
- [Issue #51][#51], which added the skills the guide lists
- [Issue #166][#166]
- [Issue #183][#183]
- [Issue #200][#200], which split `src/options.ts` by command
- [Issue #215][#215], which added `okf hook`, Claude Code's to run
- [How okf hook checks a record after Claude Code edits it](claude-hook.md)
- [#242], which added the rename to the re-stamp exceptions
- [#387], which added a trivial edit to them
- [#428], which added an entry that follows a module split to them
- [#469], which added `okf init --list`
- [#476], which gave the block a short text of its own
- [#490], which added `stale_after` and a re-pinned permalink to the re-stamp exceptions
- [What `okf init` writes, and how it keeps the agent block current](init.md)
- [Who verifies a record](who-verifies.md)
- [How okf-tools lays out its commands](command-layout.md)
- [#208], which added `okf dashboard` and its line
- [#365], which added `okf spec` and its line
- [How okf-tools ships the spec it follows](vendored-spec.md)
- [#510], which added `okf leave-draft` and its line
- [How okf leave-draft leaves drafts from a terminal](leave-draft-command.md)
- [#506], which added `okf config` and its line
- [#509], which added `okf config`'s edits of the other settings to its line
- [#508], which added `okf migrate-names` and its line
- [How okf config lists and edits the config](config-command.md)
- [How okf migrate-names moves a signer's name out of their actor](migrate-names.md)

[^guide]: `src/guide.ts`, the `okf guide` text and record rules.

[^agent-block]: `src/agent-block.ts`, the agent block's text and markers.

[^restamp-exceptions]: `src/restamp-exceptions.ts`, the edits that keep a record's `generated` and `status`.

[^options-guide]: `src/options/guide.ts`, okf guide's flags and usage.

[#50]: https://github.com/jjloneman/okf-tools/issues/50
[#51]: https://github.com/jjloneman/okf-tools/issues/51
[#166]: https://github.com/jjloneman/okf-tools/issues/166
[#183]: https://github.com/jjloneman/okf-tools/issues/183
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#215]: https://github.com/jjloneman/okf-tools/issues/215
[#242]: https://github.com/jjloneman/okf-tools/issues/242
[#365]: https://github.com/jjloneman/okf-tools/issues/365
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#428]: https://github.com/jjloneman/okf-tools/issues/428
[#469]: https://github.com/jjloneman/okf-tools/issues/469
[#476]: https://github.com/jjloneman/okf-tools/issues/476
[#490]: https://github.com/jjloneman/okf-tools/issues/490
[#506]: https://github.com/jjloneman/okf-tools/issues/506
[#508]: https://github.com/jjloneman/okf-tools/issues/508
[#509]: https://github.com/jjloneman/okf-tools/issues/509
[#510]: https://github.com/jjloneman/okf-tools/issues/510
