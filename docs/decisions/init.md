---
type: Decision
title: "What `okf init` writes, and how it keeps the agent block current"
description: "`okf init` writes the okf config, in `okf.config.json` or the `okf` key of `package.json`, a block of agent rules between two marker lines in `AGENTS.md`, rewriting only the text between them, the okf skills in `.claude/skills`, marked `.gitattributes` lines for the merge driver, and under `--claude-hook` the `okf hook` entry in `.claude/settings.json`, then sets the driver in the clone's git config; malformed markers, skills it didn't write and another driver's lines are refused, a part `okf.skip` lists is left out, `--check` fails when any of them is missing or stale, and `--list` reports every part okf-tools offers, with the next step for each one missing."
tags:
  - copilot
  - gitattributes
  - instructions
  - okf-hook
  - okf-init
  - okf-merge-driver
  - package-json
  - refusals
  - safety
  - skills
sources:
  - id: agent-block
    resource: ../../src/agent-block.ts
    title: src/agent-block.ts, the agent block's text and markers
  - id: gitattributes
    resource: ../../src/gitattributes.ts
    title: src/gitattributes.ts, the okf lines okf init keeps in .gitattributes
  - id: init
    resource: ../../src/init.ts
    title: src/init.ts, the okf init command
  - id: init-config
    resource: ../../src/init-config.ts
    title: src/init-config.ts, the okf config okf init plans
  - id: init-hook
    resource: ../../src/init-hook.ts
    title: src/init-hook.ts, okf init's Claude Code half
  - id: init-list
    resource: ../../src/init-list.ts
    title: src/init-list.ts, the okf init --list report
  - id: init-list-ci
    resource: ../../src/init-list-ci.ts
    title: src/init-list-ci.ts, the workflow files that run okf check
  - id: init-list-files
    resource: ../../src/init-list-files.ts
    title: src/init-list-files.ts, the parts about the files okf init writes
  - id: init-list-parts
    resource: ../../src/init-list-parts.ts
    title: src/init-list-parts.ts, the parts okf init --list reports
  - id: init-merge
    resource: ../../src/init-merge.ts
    title: src/init-merge.ts, okf init's merge-driver half
  - id: init-parts
    resource: ../../src/init-parts.ts
    title: src/init-parts.ts, the parts okf.skip can leave out
  - id: init-skip
    resource: ../../src/init-skip.ts
    title: src/init-skip.ts, which parts an okf init run leaves out
  - id: merge-config
    resource: ../../src/merge-config.ts
    title: src/merge-config.ts, the git config that turns the merge driver on
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification, v0.3
  - id: options-init
    resource: ../../src/options/init.ts
    title: src/options/init.ts, okf init's flags and usage
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-28T08:42:45Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-15T17:10:21Z" }
  - { by: "human:jjloneman", at: "2026-12-15T22:28:46Z" }
  - { by: "human:jjloneman", at: "2026-12-15T23:31:39Z" }
  - { by: "human:jjloneman", at: "2026-12-16T00:12:53Z" }
  - { by: "human:jjloneman", at: "2026-12-16T01:00:11Z" }
  - { by: "human:jjloneman", at: "2026-12-16T06:36:35Z" }
  - { by: "human:jjloneman", at: "2026-12-19T03:06:53Z" }
  - { by: "human:jjloneman", at: "2026-12-19T23:18:44Z" }
  - { by: "human:jjloneman", at: "2026-12-25T08:02:19Z" }
  - { by: "human:jjloneman", at: "2026-12-28T09:55:04Z" }
---

# What `okf init` writes, and how it keeps the agent block current

Each repo that uses okf-tools hand-wrote its OKF rules for agents, and the copies drifted from what the tool does. `okf init` writes the config and one marked block of agent rules, and running it again after an upgrade refreshes the block from the installed version.

## Decision

As of 2026-11-25, from `src/init.ts`[^init], `src/agent-block.ts`[^agent-block], `src/options.ts` (since #200, `src/options/init.ts`[^options-init]), and the README:

- **The block sits between two whole lines, `<!-- okf:start -->` and `<!-- okf:end -->`,** and only the text between them is ever rewritten. A marker must start its line, so one quoted in an indented code block isn't taken for one; one quoted in a ``` fence still is, and is then refused as a repeat. A byte order mark before the first line is kept and skipped.
  - **Rejected:** owning the whole file, which would overwrite a repo's own rules.
  - **Rejected:** a heading as the boundary, since a heading's section runs to the next heading, which the repo may move or edit.
- **A file with no block gets it at the end, after a blank line, and a missing file is created.** The block takes the file's line breaks, CRLF when its first one is.
- **Malformed markers are refused, and nothing is written:** a marker without its pair, a repeated one, or the end before the start. The person fixes them by hand.
  - **Rejected:** repairing them, which means guessing where the person's text ends.
- **`AGENTS.md` gets the block, unless `okf.skip` lists `agent-block`, as below; `.github/copilot-instructions.md` gets it under `--copilot`,** or whenever it already holds a marker, so a refresh doesn't depend on remembering the flag. A Copilot file that isn't asked for and can't be read is skipped, not refused.
- **The okf config takes the flags over what's there**, planned in `src/init-config.ts`[^init-config]. `--bundle` replaces `okf.bundles`, read from where it's run and stored from the repo root; `--by` sets `okf.verifiedBy`, and `--skip` replaces `okf.skip`. Only the changed member's text changes, found by position: every other byte of the file is kept, comments included, and the new value follows the file's indent, line breaks, and whether its arrays sit on one line (a one-line file stays on one line). It's written only when the config changes.
  - As of 2026-12-18, it writes the config where the repo keeps it, `okf.config.json` or the `okf` key of `package.json`, as [Where okf-tools reads its settings](config-file.md) says ([#505]): each setting the flags change is one top-level member of `okf.config.json`, or, as of [#517], one member inside `package.json`'s `okf`, which is rewritten whole only when its first setting doesn't start a line of its own, such as when it's missing, empty or on one line.
  - **Rejected:** re-serializing the whole file with `JSON.stringify`, which reformats unrelated keys, unescapes strings, and rewrites numbers such as `1.0`, so a Prettier check fails after every run.
  - The bundles must already exist inside the repo, checked as `okf verify` checks them; `okf init` creates no folders or records.
  - **A bundle with no root `index.md` gets a line that says how to add one**, as of 2026-12-15 ([#474]): create it with `okf_version` in its frontmatter, then run `okf index`, which lists the records. OKF v0.3 §8.1 says producers "SHOULD put a bundle-root `index.md` with `okf_version` in each bundle"[^okf-spec], and until then only `okf check` said so (`W125`).[^init-config]
    - It's judged as `okf check` judges it, by the files git would track, so an index git ignores or `okf.exclude` leaves out counts as none. One with no `okf_version` is left to `okf check`.
    - `okf init --check` doesn't look for it, so no repo that passes today starts to fail.
    - **Rejected:** writing the file, since `okf init` creates no records or indexes, and how an index introduces its bundle is the person's to write.
  - **An actor is optional:** with none set, it says `okf verify` will need `--by`. One that is set, by `--by` or in the config, must be an actor a record can hold, so init never passes a config `okf verify` rejects.
    - **Rejected:** requiring one, since `okf verify --by` can name the signer, and a shared repo may leave `okf.verifiedBy` unset on purpose.
  - **A repo with no `package.json` gets a new `okf.config.json`**, as of 2026-12-18 ([#505]); until then `okf init` refused and said to add a `package.json`.
    - **Rejected:** creating a `package.json` when there's none, which would make a repo without Node look like a package.
- **Every file is planned before any is written,** so a refusal in one writes none. Each file, `package.json` included, must resolve inside the repo, an existing one must be a file, and a missing one's nearest existing ancestor must be a folder, so a write can't fail on a known problem after others have landed. A write that fails midway names the files already written. It never commits.
- **It writes the okf skills to `.claude/skills/<name>/SKILL.md`,** whole, refreshing only a file an earlier `okf init` wrote, and refusing one it didn't, writing nothing (#51); see [Which skills okf-tools ships, and how okf init installs them](skills.md).
- **As of 2026-11-29, it writes `.gitattributes` lines that hand each bundle's records to `okf merge-driver`** (#198; see [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md)), between `# okf:start` and `# okf:end` lines, by the agent block's rules: rewritten in place, else added at the end, with malformed markers refused.[^gitattributes]
  - Each bundle gets `<bundle>/**/*.md merge=okf`, every Markdown file at any depth, its `index.md` included, which the driver merges as git would, since it has no stamps; a bundle at the root gets `*.md`.
    - **Rejected:** `<bundle>/*.md`, as the README named it before, which misses a record in a subfolder.
  - A bundle path is escaped and quoted as git reads it: a wildcard, a backslash and a leading `!` take a backslash, and a path with a space, a quote, a backslash or a control character, or a leading `#`, goes in C-style quotes, so each matches itself.
    - **Rejected:** refusing such a path, which left a repo whose bundle has one unable to run `okf init` at all.
  - **A line outside the markers that sets `merge` for the same pattern, or for `<bundle>/*.md`, to anything but `merge=okf`, is refused, and nothing is written**: someone chose that driver.
    - A line that already says `merge=okf`, as the README once said to add by hand, is kept.
    - **Rejected:** overriding it, since the okf lines come last and git takes the last match, which would silently undo someone's choice.
    - **Rejected:** a warning alone, which leaves which driver runs to the lines' order.
    - Only the same pattern counts: a broader one written after the markers, such as `*.md merge=union`, still wins, as git reads it.
- **As of 2026-12-03, `--claude-hook` adds `okf hook` to `.claude/settings.json`, and without it `okf init` leaves the settings alone**, the default [#215] asked to decide, since the hook runs after every agent edit for everyone who runs Claude Code in the repo; see [How okf hook checks a record after Claude Code edits it](claude-hook.md).[^init-hook]
  - **Rejected:** writing it by default, beside the skills, which would change every agent session in each repo that runs `okf init` to refresh its block, with no way to say no but deleting it after every run.
  - **Rejected:** a prompt, since `okf init` runs without prompts, in scripts and CI as well as by hand.
  - Settings that already hold okf's hook are refreshed without the flag, as a Copilot file that holds the block is, so an upgrade doesn't depend on remembering it.
  - `--check --claude-hook` fails when the settings don't hold the current hook; `--check` alone checks it only when they hold one.
- **As of 2026-12-13, `--workflows` writes the GitHub Actions caller of `okf-check.yml`, and `--sign-off-environment` the caller of `okf-sign-off.yml`, pinned to the installed release, and every later `okf init` refreshes them** ([#374]); see [How okf init writes the workflow callers](workflow-callers.md). As of 2026-12-15, `--dashboard` writes the caller of `okf-dashboard.yml` the same way ([#208]; see [How okf dashboard lists the records to verify](dashboard.md)).
- **As of 2026-12-15, a repo can leave out a part `okf init` writes by default, by listing it in `okf.skip`** ([#475]): `agent-block`, the block in `AGENTS.md`; `merge-driver`, the `.gitattributes` lines and the clone's git config; or `skills`. Until then, a repo that wanted only the workflow callers failed `okf init --check` for the files it left out.[^init-parts]
  - **`okf init --skip <part>`, repeatable, writes the setting**, replacing the list, as `--bundle` replaces `okf.bundles`. So a part left out of the list comes back, and bringing back the last one means deleting `okf.skip` by hand.
  - **Every later run reads it:** `okf init` neither writes a skipped part's files nor refuses one it couldn't write, `okf init --check` doesn't check them, and each prints one line naming what's skipped.[^init-skip]
  - **It never deletes.** A file that still holds a skipped part is named, since that copy is no longer refreshed, and it doesn't fail `--check`. The clone's git config isn't looked at, since it's the clone's own.
  - **`--git-config-only` with `merge-driver` skipped says so, sets nothing and exits `0`**, since an install script may run it. So that mode now reads the okf config; no key but `okf.skip` stops it.
    - As of 2026-12-18 ([#505]), a config it can't read, settings in both files, or an `okf.skip` it can't read is said too, with nothing set and exit `0`, so an install never fails on it; until then a `package.json` that wasn't JSON failed it.
  - The Claude Code hook, the Copilot file and the callers have no name in the list: each is written only when asked for. `--copilot` still writes its file when `agent-block` is skipped.
  - An unknown name in `okf.skip` is refused, listing the valid ones, by every command that reads the config, as any other key's bad value is.
  - okf-tools 0.7.0 and earlier ignore the setting, so an older copy writes every part again.
  - **Rejected:** a flag alone, such as `--only workflows`, since nothing remembers it, and the plain `okf init` an upgrade calls for would write every part.
  - **Rejected:** a list of the parts to keep, since a part a later release adds would be left out without a word.
  - **Rejected:** refreshing only what's already there, since a new repo would get nothing, and a deleted block or skill would go unnoticed.
- **Then it sets `merge.okf.name` and `merge.okf.driver` in the clone it's run in**, the owner's call on #198, since git never reads its config from the repo.[^init-merge]
  - **Rejected:** writing `.gitattributes` alone, with a README step for each clone, which a clone that skips it gets wrong silently: git ignores `merge=okf` and merges the records as text.
  - **Rejected:** a committed file each clone pulls in with `include.path`, which still takes one `git config` per clone.
  - The settings are set after every file is written, with `git config --local`, and one already current, from any scope, is left alone. A failure prints git's reason; the files stay written.
  - The driver is set before the name, since git refuses to merge at all, `custom merge driver okf lacks command line`, in a clone with the name and no driver.
  - **The driver runs `node_modules/.bin/okf`**, which every package manager links, since git runs a merge driver from the top of the working tree, a linked worktree's included.[^merge-config]
    - In a repo that holds the source of the okf running, outside `node_modules`, it runs `node <that file>` instead, such as `node src/okf-bin.ts` in okf-tools' own clone, whose package isn't built on install.
    - **Rejected:** `pnpm exec okf`, as the README named it before, which assumes pnpm.
    - **Rejected:** a flag that names the command, which okf-tools alone would need.
    - **The driver runs that command with `--version` first**, and when that fails, such as in a worktree before its install, or with no `node` on `PATH`, it runs `git merge-file` instead, so git stops with its own markers.
      - **Rejected:** testing only that `node_modules/.bin/okf` or `node_modules` exists, which misses an install that can't start.
      - **Rejected:** running the command regardless, since a driver that can't start leaves the current side in the file with no markers, which a `git add` would take as resolved, losing the other side.
  - **`--no-git-config` leaves the git config alone**, for a run that can't or shouldn't set it, such as CI or a read-only clone. **`--git-config-only` sets only it**, writing no file and reading no bundle, as on install. The two can't be combined, and `--git-config-only` takes no `--bundle`, `--by`, `--claude-hook`, `--copilot`, `--dashboard`, `--workflows`, `--sign-off-environment` or `--skip`.
    - **Rejected:** no flag, which would fail `okf init --check` in every CI clone, and leave an install script rewriting the repo's files.
- **okf-tools sets its own clones up on `pnpm install`**: its `prepare` script runs `node src/okf-bin.ts init --git-config-only || true` after it sets `core.hooksPath`, so the source runs before `dist/` exists, and an install never fails for it. Its `.gitattributes` names `docs/decisions` and `docs/references`.
  - **Rejected:** the two `git config` lines written into `package.json` by hand, which would drift from what `okf init` sets and `--check` expects.
- **`okf init --check` writes nothing,** and exits `1` when a target is missing, has no block, has a stale one, or has malformed markers; when a skill is missing, stale, or not its own; when `.gitattributes` doesn't hold the current okf lines; when the settings it checks don't hold the current okf hook; when a workflow caller it checks isn't current, as [How okf init writes the workflow callers](workflow-callers.md) says; or when the clone's git config doesn't turn the driver on. A part `okf.skip` lists isn't checked. Of the `okf` config, it reads `okf.bundles` and `okf.skip`, and checks one thing: as of 2026-12-25 ([#555]), it exits `1` when `okf.config.json`'s `$schema`, in the form `okf init` writes, names an earlier release than the one running, as [Where okf-tools reads its settings](config-file.md) says; until then it checked nothing of the config. `--check` takes no `--bundle`, `--by`, `--sign-off-environment` or `--skip`.
  - For `.gitattributes`, that's a missing file, no okf lines, stale ones, malformed markers, or a line naming another driver for the same records; it reads `okf.bundles` to know the lines, and fails when there are none.
  - **A clone missing only the git config fails too**, naming each setting unset or out of date, the owner's call on #198: that clone merges the records as text. `--no-git-config` skips the git config, since a CI clone never has it, and `--git-config-only` checks only it.
- **As of 2026-12-15, `okf init --list` reports every part okf-tools offers, whether the repo uses it, and the next step for each gap** ([#469]). Until then, nothing showed a repo what it could still turn on: `--check` names an optional part only when it's asked for or already there, and the guide reads nothing from the repo.[^init-list]
  - **It writes nothing and exits `0` whatever it finds,** an okf config it can't read included, or one in both files, since a missing part may be the repo's choice. `--check` stays the one that fails.
  - **Each part is `in use`, `outdated`, `missing` or `not applicable`,** the last for one the repo can't use or lists in `okf.skip`. One that's there but broken or incomplete is `outdated`, with the reason.
  - **The parts are one table, `LISTED_PARTS`,** and a test fails when an `okf init` flag, an `okf.*` setting or a reusable workflow has neither a part there nor a stated reason to have none.[^init-list-parts]
  - **The files `--check` checks are judged by the same functions,** and a test compares the two, so they can't disagree.
  - **As of 2026-12-28, `okf.config.json`'s `$schema` is a part of its own, `config-schema`** ([#560]), settled with the owner on that date; until then `--check` failed on one that was behind and `--list` showed no gap.[^init-list-files]
    - It's `outdated` when it's behind, with `okf init` as the next step: `readSchemaState` judges it for `--check` too, from the same files, so the two can't disagree.
    - A config with another setting it can't read still shows the gap, though `okf init` moves nothing until that's fixed. `--check` names the gap there too, unless it stops first, at a bad `skip` or settings in both files.
    - One for a later release is `in use`. With no `okf.config.json`, no `$schema`, one okf-tools didn't write, or a build that isn't a published release, there's nothing to move, so it's `not applicable`; so is a config that can't be read and shows no gap.
    - The report's `schemaVersion` stays `1`: a new part adds an entry to `parts`, not a change to its shape.
    - **Rejected:** a note on another part's row, such as the bundles': the row would be `outdated` for something its title doesn't name, and a program reading the JSON couldn't tell the two gaps apart.
  - **It runs in a repo without okf-tools,** through `npx -p @jjloneman/okf-tools@latest`, and has no network code: it reports the parts of the version running, and compares that version with the repo's. There it finds each folder whose `index.md` declares an `okf_version`, unless git ignores it, and names it in the steps.
    - **Rejected:** suggesting `pnpm dlx`, which, in a repo with a 7-day release floor, ran 0.2.0 when 0.6.0 was the newest, even with `@latest`.
  - **A repo's own check in CI counts** when a file in `.github/workflows` runs `okf check`, or runs a `package.json` script whose own text does. Anything less direct isn't guessed at, so the row says no check was found, not that the repo has none.[^init-list-ci]
  - A repo's own `okf:*` scripts, which okf-tools may replace, aren't mentioned.
  - **A plain `okf init` ends by counting the optional parts that are off,** since a run after an upgrade is when a new one is worth seeing.
  - **Rejected:** a new `okf doctor` command, which needs the same table and a whole command, and whose name suggests finding problems in records, as `okf check` does.
  - **Rejected:** a skill, which goes stale and reaches only the repos that have it.
  - **Rejected:** a docs page, which can't see the repo.
- **The block's text is one constant, `AGENT_BLOCK`,** which the README's Agents section quotes, and a test keeps the two the same.
  - **As of 2026-12-15, it's a short text of its own that points at `okf guide`** ([#476]), where until then it held the guide's record rules and tag rules in full; see [What `okf guide` prints](guide.md) for what it keeps and why.
  - It names only commands that exist, and a test checks that the guide has a line for each.
- **As of 2026-12-15, a block that differs only in spaces, tabs and line breaks counts as current** ([#476]), for `okf init`, which leaves it as it is, and for `--check`. Until then, a repo whose Prettier wraps Markdown had the two undo each other: each format made the block out of date, and each `okf init` made it unformatted.[^agent-block]
  - It's also wrapped at 80 columns, where a test checks Prettier leaves it alone with `proseWrap` as `always` and as `preserve`.
  - The skills are compared the same way (see [Which skills okf-tools ships](skills.md)). The `.gitattributes` lines and the workflow callers are still compared as written, since whitespace matters in both.
  - **Rejected:** only wrapping the block at 80 columns, which fails at any other width.

## Why

- Rules copied by hand go stale silently; a block written from the installed version, with a `--check` for CI, makes the drift visible and the fix one command.
- Rewriting only between markers keeps a repo's stricter rules, which [Who verifies a record](who-verifies.md) expects it to state in its own instructions.
- Refusing malformed markers and planning every file first mean a refresh can't damage what's outside the block.

## Links

- [Issue #49][#49]
- [Issue #50][#50], which added `okf guide`
- [Issue #51][#51], which added the skills
- [Issue #53][#53], which added `okf tags`
- [Issue #65][#65], which added the tag rules to the block's plan
- [Issue #66][#66], which added the tag rules the block held until [#476]
- [Issue #198][#198], where `okf init` came to set the merge driver up
- [Issue #200][#200], which split `src/options.ts` by command
- [Issue #208][#208], where `okf init` came to write the dashboard's caller under `--dashboard`
- [Issue #215][#215], where `okf init` came to add the Claude Code hook under `--claude-hook`
- [Issue #374][#374], where `okf init` came to write the workflow callers
- [Issue #469][#469], where `okf init` came to list every part under `--list`
- [Issue #474][#474], where `okf init` came to name a missing root `index.md`
- [Issue #475][#475], where a repo came to leave parts out with `okf.skip`
- [Issue #476][#476], which cut the block down and compared it with whitespace collapsed
- [Issue #505][#505], where `okf init` came to write `okf.config.json`, and a repo with no `package.json` came to be set up
- [Issue #517][#517], where `okf init` came to write one setting inside `package.json`'s `okf` member
- [Issue #555][#555], where `okf init --check` came to fail on an `okf.config.json` whose `$schema` is behind the running release
- [Issue #560][#560], where `okf init --list` came to report that `$schema` as a part of its own
- [How okf init writes the workflow callers](workflow-callers.md)
- [How okf-tools lays out its commands](command-layout.md)
- [What `okf guide` prints](guide.md)
- [Which skills okf-tools ships, and how okf init installs them](skills.md)
- [How a record's tags are laid out](tags-layout.md)
- [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md)
- [How okf hook checks a record after Claude Code edits it](claude-hook.md)
- [Who verifies a record](who-verifies.md)

[^init]: `src/init.ts`, the `okf init` command.

[^agent-block]: `src/agent-block.ts`, the agent block's text and markers.

[^gitattributes]: `src/gitattributes.ts`, the okf lines `okf init` keeps in `.gitattributes`.

[^init-list]: `src/init-list.ts`, which builds and prints the report.

[^init-list-ci]: `src/init-list-ci.ts`, which finds the workflow files that run `okf check`.

[^init-list-files]: `src/init-list-files.ts`, `readConfigSchema` and the readers of the other files `okf init` writes.

[^init-list-parts]: `src/init-list-parts.ts`, the one table of the parts `okf init --list` reports.

[^init-merge]: `src/init-merge.ts`, which checks or sets the lines and the clone's git config.

[^merge-config]: `src/merge-config.ts`, the git config that turns the driver on, and the command it runs.

[^options-init]: `src/options/init.ts`, okf init's flags and usage.

[^init-config]: `src/init-config.ts`, the okf config that `okf init` plans, in `okf.config.json` or the `okf` key of `package.json`.

[^okf-spec]: The OKF v0.3 text okf-tools follows.

[^init-hook]: `src/init-hook.ts`, which plans or checks the hook in `.claude/settings.json`.

[^init-parts]: `src/init-parts.ts`, the one table of the parts `okf.skip` can leave out.

[^init-skip]: `src/init-skip.ts`, which reads the parts a run leaves out, and names them.

[#49]: https://github.com/jjloneman/okf-tools/issues/49
[#50]: https://github.com/jjloneman/okf-tools/issues/50
[#51]: https://github.com/jjloneman/okf-tools/issues/51
[#53]: https://github.com/jjloneman/okf-tools/issues/53
[#65]: https://github.com/jjloneman/okf-tools/issues/65
[#66]: https://github.com/jjloneman/okf-tools/issues/66
[#198]: https://github.com/jjloneman/okf-tools/issues/198
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#208]: https://github.com/jjloneman/okf-tools/issues/208
[#215]: https://github.com/jjloneman/okf-tools/issues/215
[#374]: https://github.com/jjloneman/okf-tools/issues/374
[#469]: https://github.com/jjloneman/okf-tools/issues/469
[#474]: https://github.com/jjloneman/okf-tools/issues/474
[#475]: https://github.com/jjloneman/okf-tools/issues/475
[#476]: https://github.com/jjloneman/okf-tools/issues/476
[#505]: https://github.com/jjloneman/okf-tools/issues/505
[#517]: https://github.com/jjloneman/okf-tools/issues/517
[#555]: https://github.com/jjloneman/okf-tools/issues/555
[#560]: https://github.com/jjloneman/okf-tools/issues/560
