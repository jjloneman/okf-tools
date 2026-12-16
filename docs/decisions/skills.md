---
type: Decision
title: "Which skills okf-tools ships, and how okf init installs them"
description: "`okf init` installs three Agent Skills in `.claude/skills`, okf-record, okf-review and okf-architecture, written whole from the installed version; they cover the trust workflow and point at upstream's okf-generate for content, never write `verified`, and stamp only through the CLI."
tags:
  - agents
  - claude-code
  - guidance
  - instructions
  - okf-init
  - skills
  - timestamps
  - upstream
  - verification
sources:
  - id: guide
    resource: ../../src/guide.ts
    title: src/guide.ts, the okf guide text and record rules
  - id: init
    resource: ../../src/init.ts
    title: src/init.ts, the okf init command
  - id: skills
    resource: ../../src/skills.ts
    title: src/skills.ts, the skills okf init installs
  - id: tag-rules
    resource: ../../src/tag-rules.ts
    title: src/tag-rules.ts, how an agent chooses a record's tags
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-16T17:37:57Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
  - { by: "human:jjloneman", at: "2026-12-15T01:55:55Z" }
  - { by: "human:jjloneman", at: "2026-12-15T17:10:21Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:31:39Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:45:57Z" }
---

# Which skills okf-tools ships, and how okf init installs them

A CLI can't write a record's prose; an agent can, but it needs to be told how, and instructions an agent can skip or misremember must never own the clock or the sign-off. okf-tools ships three Agent Skills for the prose and keeps both of those in the CLI.

## Decision

As of 2026-11-25, from `src/skills.ts`[^skills], `src/init.ts`[^init], `src/guide.ts`[^guide], and the README:

- **Three skills ship, one constant each in `src/skills.ts`:**
  - **`okf-record`** is the trust workflow around a record: start it with `okf new`, move it with `okf mv`, re-stamp it with `okf touch --draft` after every edit apart from a change to `tags` alone, to the order of `sources` alone, to the order of the top-level keys alone, to `stale_after` alone ([#490]), to a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from, to a `sources` entry that follows a module split ([#428]), to a `sources` permalink re-pinned to another commit with nothing else in its entry changed ([#490]), or a trivial edit, formatting, whitespace or a link repair, as `okf mv` and `okf format` make ([#387]), never re-stamp it when only a file it cites changed, keep it `status: draft`, write `tags` by the shared rules in `src/tag-rules.ts`[^tag-rules], which `okf guide` prints too, and leave sign-off to `okf verify`.
    - Its tag audit finds records with too few or too many tags, proposes every new list in one table, and writes only the lists the person approves, without re-stamping them (see [How okf new and okf touch stamp generated](new-and-touch.md)).
  - **`okf-review`** reads `okf status --format json` and `okf diff`, and summarizes for the person what changed in meaning in each record since their last sign-off, and what to check; it writes nothing.
  - **`okf-architecture`** creates, updates, or audits a `type: Architecture` record written from the code it lists in `sources`, from a fixed outline, with every claim footnoted to a source. Each version of the record names the commit it was written from, and an update rewrites only the sections whose cited sources changed since that commit; an audit reports one verdict per claim and edits nothing.
- **The record skill narrows to what okf-tools owns, and points at upstream's `okf-generate` skill for what goes in a record.** okf-generate, which OKF v0.3 ships, already covers sources, footnotes, types, links, and index and log files, so restating it would drift.
  - **Rejected:** a record skill that restates the content rules.
  - Where the two differ, okf-record wins in a repo that uses okf-tools. **okf-generate records a `human:<id>` verification once the person confirms the content; no okf-tools skill writes `verified`**, and only `okf verify` signs a record off: the person signs off with `okf verify`, or an agent runs `okf verify --yes` only when asked, naming the records.
  - okf-generate's examples write `tags` as a one-line list; okf-record says to write a block list, per [How a record's tags are laid out](tags-layout.md).
  - okf-record also says to cite in `sources` each repo file a record was written from, since that's what lets `okf check`'s source rules warn when the code moves after a sign-off (issue #133). The record rules in `src/guide.ts`[^guide] say it too, so a repo that reads `okf guide` without the skill learns it (issue #135).
- **No skill writes a timestamp or tells an agent how to type one.** A new record comes from `okf new` and an edited one is re-stamped by `okf touch`, per [How okf new and okf touch stamp generated](new-and-touch.md).
- **`okf init` writes each skill to `.claude/skills/<name>/SKILL.md`, whole,** where Claude Code finds a repo's skills, and `--check` fails when one is missing or out of date.
  - Each file carries a marker line after its frontmatter, so a refresh rewrites only a file an earlier `okf init` wrote. A file there without the marker is someone's own skill, and is refused, writing nothing.
  - **Rejected:** a marked block inside the file, as `AGENTS.md` has, since a skill is okf-tools' text from end to end, and a repo that wants to change one copies it under another name.
  - **A copy that differs only in spaces, tabs and line breaks counts as current, as of 2026-12-15 ([#476]),** so neither Prettier, which rewraps Markdown to a repo's own width, nor a Windows checkout fails `--check`, and `okf init` leaves the copy as it is. Until then only CRLF line breaks were allowed for.
    - A non-breaking space still counts as a change, since it breaks a command pasted into a shell.
    - **Accepted:** a hand edit to whitespace alone counts as current too, such as a nested bullet moved up a level or frontmatter joined onto one line, which no formatter makes. Telling it from a rewrap would mean parsing both copies as Markdown.
  - **As of 2026-12-15, `okf init --skip skills` leaves the skills out, and saves that in `okf.skip`** ([#475]), so a repo that doesn't want them, whose `.claude` is linked from outside it, or that holds its own skill under an okf name can still run `okf init`. [What `okf init` writes](init.md) has the rules every skipped part follows.
    - All three are skipped together.
    - **Rejected:** a `--no-skills` flag, since nothing would remember it, and the next plain `okf init` would write them again.
  - The guide lists each skill and when to load it, from the same constants.
- **No plugin packaging, for now.** Upstream ships its skills with Claude and Codex plugin manifests, installed from its repo. A plugin installed from git would float apart from the version in the repo's lockfile, while `okf init` writes the skills that match the installed commands.
  - **Rejected for now:** Claude and Codex plugin manifests in the package, and an `.agents/skills` copy for other agents; either is revisited when someone asks for an agent other than Claude Code.

## Why

- The CLI owns the clock and the sign-off because a skill is only instructions; okf-tools' own commands refuse what a skill might get wrong.
- Pointing at okf-generate keeps one source for OKF's content rules, which upstream maintains, and leaves okf-tools' skills about what it alone adds.
- Writing the skills from the installed version, with a `--check` for CI, keeps them in step with the commands they name, as the agent block does.

## Links

- [Issue #51][#51], and its comment of 2026-11-25 comparing it with OKF v0.3
- [Issue #65][#65], which added the block-list tags to its plan
- [Issue #66][#66], which added the tag rules and the tag audit
- [Issue #133][#133], which added citing a record's repo files in `sources`
- [Issue #135][#135], which put the same rule in `okf guide`'s record rules
- [Upstream's okf-generate skill](https://github.com/open-knowledge-format/open-knowledge-format/tree/527e81aff55992be21507e97004286789126f88c/skills/okf-generate)
- [What `okf init` writes, and how it keeps the agent block current](init.md)
- [What `okf guide` prints, and where the agent rules are written](guide.md)
- [Who verifies a record](who-verifies.md)
- [#387], which added a trivial edit to the re-stamp exceptions the skill quotes
- [#428], which added an entry that follows a module split to them
- [#475], which let a repo skip the skills
- [#476], which counted a rewrapped skill as current
- [#490], which added `stale_after` and a re-pinned permalink to the re-stamp exceptions the skill quotes

[^skills]: `src/skills.ts`, the skills `okf init` installs.

[^init]: `src/init.ts`, the `okf init` command.

[^guide]: `src/guide.ts`, the `okf guide` text and record rules.

[^tag-rules]: `src/tag-rules.ts`, how an agent chooses a record's tags.

[#51]: https://github.com/jjloneman/okf-tools/issues/51
[#65]: https://github.com/jjloneman/okf-tools/issues/65
[#66]: https://github.com/jjloneman/okf-tools/issues/66
[#133]: https://github.com/jjloneman/okf-tools/issues/133
[#135]: https://github.com/jjloneman/okf-tools/issues/135
[#387]: https://github.com/jjloneman/okf-tools/issues/387
[#428]: https://github.com/jjloneman/okf-tools/issues/428
[#475]: https://github.com/jjloneman/okf-tools/issues/475
[#476]: https://github.com/jjloneman/okf-tools/issues/476
[#490]: https://github.com/jjloneman/okf-tools/issues/490
