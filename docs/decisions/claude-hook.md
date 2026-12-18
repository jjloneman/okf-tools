---
type: Decision
title: "How okf hook checks a record after Claude Code edits it"
description: "`okf init --claude-hook`, off by default, adds `okf hook` to `.claude/settings.json` as a `PostToolUse` hook on `Edit` and `Write`; it runs `okf check`'s rules on the file the tool wrote when it's in a bundle, and shows the agent each error and warning but the draft notice as `additionalContext`, never blocking the edit."
tags:
  - agents
  - claude-code
  - config
  - hooks
  - okf-check
  - okf-hook
  - okf-init
  - safety
sources:
  - id: check-read
    resource: ../../src/check-read.ts
    title: src/check-read.ts, the reading half of okf check
  - id: claude-code-hooks
    resource: https://code.claude.com/docs/en/hooks
    title: Claude Code's hooks reference
  - id: cli-hook
    resource: ../../src/cli/hook.ts
    title: src/cli/hook.ts, okf hook's runner, which reads stdin
  - id: hook
    resource: ../../src/hook.ts
    title: src/hook.ts, the okf hook command
  - id: init-hook
    resource: ../../src/init-hook.ts
    title: src/init-hook.ts, okf init's Claude Code half
  - id: options-hook
    resource: ../../src/options/hook.ts
    title: src/options/hook.ts, okf hook's usage
  - id: record-bases
    resource: ../../src/record-bases.ts
    title: src/record-bases.ts, the base record each changed record's sign-off came from
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-18T13:10:00Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-14T04:13:48Z" }
  - { by: "human:jjloneman", at: "2026-12-15T18:13:15Z" }
  - { by: "human:jjloneman", at: "2026-12-16T18:59:32Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:21:36Z" }
---

# How okf hook checks a record after Claude Code edits it

An agent that edits a record learned of a broken rule only when it ran `okf check`, or in CI. `okf hook` is a Claude Code `PostToolUse` hook that checks the record as soon as the agent writes it, and shows the agent what it found in the same turn.

## Decision

As of 2026-12-03, from `src/hook.ts`[^hook], `src/init-hook.ts`[^init-hook], `src/cli/hook.ts`[^cli-hook], `src/options/hook.ts`[^options-hook] and `src/check-read.ts`[^check-read], with the format read in Claude Code's hooks reference[^claude-code-hooks] and tried in a real Claude Code 2.1.322 session:

- **`okf init --claude-hook` adds it to `.claude/settings.json`; without the flag, `okf init` leaves the settings alone**, the default this issue asked to decide ([#215]); see [What `okf init` writes](init.md).
  - The entry is one matcher group under `hooks.PostToolUse`, matching `Edit|Write`, with one `command` handler and a 30-second `timeout`, in place of Claude Code's 600-second default, so a git call that hangs can't hold an edit for ten minutes.
  - **Rejected:** `MultiEdit` and `NotebookEdit` in the matcher: the reference names no `MultiEdit` tool now, and a notebook is never a record.
- **The command runs okf from `$CLAUDE_PROJECT_DIR`**, which Claude Code sets to the project's root for a hook, since the hook runs in the agent's current folder, which follows its `cd`.
  - It runs the package's bin only once it's installed, `if [ -x … ]; then … hook; fi`, so a clone before its install doesn't show a hook error after every edit; in okf-tools' own clone it runs `node` on the source, as the merge driver does, once `node_modules` exists, since the source imports its dependencies.
    - `okf init` says so when the okf the command runs isn't installed yet, as after a global install or `npx`, since the hook would run nothing.
  - **Rejected:** running the bin regardless, which in a fresh worktree shows a hook error after every `Edit` or `Write`, code files included, since a matcher can't filter by path.
- **`okf init` finds its own hook by the comment its command ends with, `# okf init --claude-hook`**, so a later version can change the command and still refresh it in place.
  - Only that handler's `command` is rewritten; its matcher, its timeout, and every other hook and setting stay as the person left them. A second okf handler, as two branches' merged settings can hold, is dropped, with a matcher group it leaves empty, since it would run the check twice. A settings file that already holds it is refreshed without the flag, as a Copilot file that holds the agent block is.
  - Only the `hooks` member of the file is rewritten, by position, as `okf init` writes a member of the okf config; inside it, the hooks are written out with the file's indent.
  - Settings that aren't a JSON object, or whose `hooks` or `hooks.PostToolUse` isn't the shape Claude Code reads, are refused under `--claude-hook`, and nothing is written; without the flag, they're skipped.
  - **Rejected:** finding the hook by its exact command, which leaves an old command behind as a second hook after an upgrade.
  - **Rejected:** a marker key in the handler, which Claude Code's settings schema may refuse.
- **`okf hook` reads the JSON Claude Code sends on stdin** and takes `tool_input.file_path`, which the reference says is always absolute for `Edit` and `Write`; the `Write` probe's input held one, and the `Edit` probe's hook found its file by it.
  - It finds the repo from the file's own folder, not from where it's run, and checks the file only when it's a Markdown file in a bundle of that repo's `okf` config. Any other file, a file outside any repo, or a repo with no `okf` config or none that names a bundle, prints nothing.
  - A file in another repository than `$CLAUDE_PROJECT_DIR`'s prints nothing too, since the project's okf may be another version than that repository uses; a linked worktree of the project's repository, by git's common folder, counts as the project.
  - The path is spelled as git will match it, so a file named in another case, on a disk that accepts it, is the record git knows.
  - Run in a terminal, it refuses to start rather than wait for input nobody sends.
  - It runs every rule `okf check` runs, on the whole bundle as `okf check` reads it, but reports only the edited file's findings, and reads only that file's cited sources' history, the slow part, through `readBundles`' `onlyPath`.
- **It shows the agent each error and warning, but `T001`, the draft notice**, since an agent writes every record as a draft and only the person signs one off; it runs the rules as `okf.drafts: allow` does, so the draft rule isn't run at all. An `info` finding, such as a stale reference, isn't shown either.
  - A file it can't read is shown too, with why.
  - A cited path whose history git can't read, which leaves the source rules without it, is shown apart from the problems, as something to tell the person about, since the agent often can't fix it.
  - The index rules report drift on the record an index gets wrong, so an edit to an `index.md` runs them alone again and shows their findings on the records it's the nearest held index of, by the rule `okf index` and `okf check` share ([#256]).
- **It reports and never blocks.** The findings go on stdout as `hookSpecificOutput.additionalContext`, with exit code `0`, which Claude Code adds beside the tool's result; the probe's agent quoted them back word for word.[^claude-code-hooks]
  - It exits `1`, with the reason on stderr, only when its input isn't JSON, the edited file is in a configured bundle and a bundle isn't a folder, or, as of 2026-12-16 ([#491]), a signer the config names isn't an actor while the `unsigned-not-draft` house rule is on, or git can't list the bundles, which Claude Code shows the person as a non-blocking hook error, since every record would go unchecked until it's fixed.
  - An `okf` config it can't read prints nothing, and is left to `okf check`: the hook can't tell which files such a config names, so it would fail after every edit to any Markdown file.
  - It checks only the bundle that owns the file, and any inside it, since no other can hold a finding it shows, and skips the walk of the branch's commits, which only the draft rule uses.
    - As of [#434], it can read Markdown files outside them: when a signed-off record's body, or as of [#490] its frontmatter, changed, `T006` searches the whole repo, as the base commit holds it, for the record the sign-off came from[^record-bases] (see [How okf check judges whether a sign-off still holds](trust-rules.md)).
  - **Rejected:** exit code `2`, which shows stderr to the agent but is the reference's blocking error.
  - **Rejected:** `"decision": "block"` with a `reason`, which reaches the agent too, but reads as a refusal the issue ruled out.
  - **Rejected:** plain text on stdout, which the reference says Claude Code doesn't show the agent for a `PostToolUse` hook.
- **Hooks for other agents are out of scope** ([#215]).

## Why

- A finding seen in the turn that caused it costs one edit to fix; seen in CI, it costs a round trip.
- The hook changes every agent session in the repo, for everyone who shares `.claude/settings.json`, so it's the person's choice to turn on.
- Checking the whole bundle keeps the hook's findings the same as `okf check`'s, such as an index rule's, while reading one file's histories keeps it to about a second.

## Links

- [Issue #215][#215], which asked for the hook and to decide its default
- [Issue #256][#256], which made the hook find an edited index's records by the rule `okf index` follows
- [Issue #434][#434], which made `T006` look for the record a sign-off came from, wherever it was on the base
- [Issue #490][#490], which made `T006` compare the frontmatter too
- [Issue #491][#491], which added the house rule that reads the config's signers
- [Issue #63][#63], which it was split out of
- [What `okf init` writes, and how it keeps the agent block current](init.md)
- [How okf check numbers, ranks and reports its rules](check-rules.md)
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [Which skills okf-tools ships, and how okf init installs them](skills.md)

[^hook]: `src/hook.ts`, the `okf hook` command.

[^init-hook]: `src/init-hook.ts`, which plans or checks the hook in `.claude/settings.json`, and builds its command.

[^cli-hook]: `src/cli/hook.ts`, which reads the JSON from the process's stdin.

[^options-hook]: `src/options/hook.ts`, `okf hook`'s usage.

[^check-read]: `src/check-read.ts`, which reads only the edited file's cited sources' history under `onlyPath`.

[^record-bases]: `src/record-bases.ts`, the base record each changed record's sign-off came from.

[^claude-code-hooks]: Claude Code's hooks reference, read 2026-12-03: the settings shape (#configuration), the matcher (#matcher-patterns), the input (#common-input-fields, #posttooluse-input), and `additionalContext` with exit codes (#posttooluse-decision-control, #exit-code-output).

[#63]: https://github.com/jjloneman/okf-tools/issues/63
[#215]: https://github.com/jjloneman/okf-tools/issues/215
[#256]: https://github.com/jjloneman/okf-tools/issues/256
[#434]: https://github.com/jjloneman/okf-tools/issues/434
[#490]: https://github.com/jjloneman/okf-tools/issues/490
[#491]: https://github.com/jjloneman/okf-tools/issues/491
