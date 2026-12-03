---
type: Decision
title: How okf-tools lays out its commands
description: One `okf` binary takes the command as its first argument, starting with `okf verify`; `okf-verify` stays as an alias that runs `okf verify` and prints under its own name; each command's flags live in their own file, and a source file a change grows past 600 lines is split.
tags:
  - aliases
  - cli
  - commands
  - exit-codes
  - file-size
  - help
  - okf-verify
  - output
sources:
  - id: bin
    resource: ../../src/bin.ts
    title: src/bin.ts, the okf-verify entry
  - id: okf-bin
    resource: ../../src/okf-bin.ts
    title: src/okf-bin.ts, the okf entry
  - id: options-shared
    resource: ../../src/options/shared.ts
    title: src/options/shared.ts, the parsers' shared reader and checks
  - id: output
    resource: ../../src/output.ts
    title: src/output.ts, the prefixed output lines
status: stable
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-03T00:10:04Z }
verified: { by: human:jjloneman, at: 2026-12-03T01:29:43Z }
---

# How okf-tools lays out its commands

The package is named okf-tools, but shipped one binary, `okf-verify`. Every planned tool needs a home, and a binary per tool would crowd a consumer's `node_modules/.bin` and leave no place to list them all.

## Decision

As of 2026-11-25, from `package.json`, `src/okf-bin.ts`[^okf-bin], `src/bin.ts`[^bin], `src/cli.ts`, `src/options.ts`, and `src/output.ts`[^output]:

- **One binary, `okf`, takes the command as its first argument.** `verify` is the first command; each new tool is another.
  - **Rejected:** a binary per tool (`okf-verify`, `okf-lint`, …), which has no command that lists them and grows `.bin` with every tool.
- **Options follow the command.** `okf` reads only its first argument: `--help` or `-h` prints the command list and `--version` prints the installed version and the OKF version it follows ([#59]), both exiting `0`; no command, one it doesn't know, or any other flag in its place prints why and the command list and exits `1`.
  - **Rejected:** flags shared across commands before the command (`okf --by <actor> verify`), which no command needs yet.
- **`okf-verify` stays as an alias.** `okf-verify <args>` runs exactly as `okf verify <args>`, with the same flags, selection rules, and exit codes, so no consumer's script or agent instruction breaks.
  - The library's `run` takes the same choice as its `program`, `okf` or `okf-verify`, and runs as `okf-verify` when it's left out, so an in-process caller from before `okf` existed works as it did.
  - Removing the alias is a breaking change, and needs a changeset of its own that says so.
- **Each name prints under its own prefix.** Output lines start with `[okf]` under `okf`, and `[okf-verify]` under the alias, and each usage text names the command as it was called (`okf verify` or `okf-verify`), so a log shows which one ran.
  - **Rejected:** `[okf-verify]` under both names, which would name a command the person never typed.

As of 2026-11-30, from `src/options/`, `src/cli.ts`, and [#200]:

- **Each command's flags live in their own file, `src/options/<command>.ts`**, with its options type, its usage text, and its parser.
  - `src/options/index.ts` holds the command list, `OKF_USAGE`, and `parseCommand`; `src/options/shared.ts` holds `ParsedArgs` and the checks several commands share; `okf format` shares `check.ts`, since it takes `okf check`'s flags.
  - `src/options.ts` had grown to 2,267 lines, sorted as one module, so each new command's lines landed among every other command's, and its last three commands sat in a second block appended after the first.
  - Callers import from the command's file, so a change to one command's flags touches its file and its test, and the commands that share them: `okf check` and `okf tags` take their formats from `status.ts`, and `okf diff` its options from `verify.ts`.
  - A new command adds its file, and its lines in `index.ts`, `src/cli.ts` and `src/guide.ts`.
  - **Rejected:** a barrel that re-exports every command from `src/options/index.ts`, which hides which command a caller depends on.
  - **Rejected:** a file per kind (the types, the usage texts, the parsers), which puts every new command in every file.
- **Every parser reads its line through `readCommandLine` in `src/options/shared.ts`**[^options-shared] (as of 2026-12-02, [#223]), which runs a strict `parseArgs` over the command's flags, answers `--help` even beside a flag `parseArgs` refuses, and turns any other refusal into a usage error with `parseArgs`' message, so each command's file holds only its own flags and checks.
  - A flag's value is never help: `--reason -h` is a usage error whose message says to pass a value starting with a dash as `--reason=-XYZ`, where before it printed the help and exited `0` ([#237]). The re-read that looks for `--help` beside a refused flag reads the command's own flags, so it knows which flags take a value.
  - **Rejected:** keeping a `parse` function per command and passing its flags beside it, which names each command's flags twice.
  - A check two commands share lives in `shared.ts`, such as `findBundlesProblem` for a command that takes bundles but no paths, or beside the command that owns it, such as `readStatusFormat` in `status.ts` for the formats `okf check` and `okf tags` take too, so the commands that share a check word its mistake the same way.
  - `okf guide`, `okf sign-off` and the commands that take bundles but no paths word a path the same way, through `findNoPathsProblem`: `okf guide takes no paths, but was given verify.`; `okf deprecate` checks `--superseded-by` with `findTextProblem`, as `okf new` and `okf touch` check the text they write.
  - **Rejected:** keeping `okf guide`'s "takes no arguments", which fits a command whose one flag is `--help` but words the same mistake two ways, and `parseArgs`' own refusal of a path for `okf sign-off`. Since `okf sign-off` now allows paths as far as `parseArgs` is concerned, its message for an unknown flag carries `parseArgs`' hint to pass a value starting with a dash after `--`, as `okf guide`'s already did, though either command then refuses that path.
  - Every command returns `ParsedArgs<Options>` but `okf guide`, whose run takes no options.
  - **Rejected:** `findFormatProblem`, which returns only the message, so each caller would still narrow the value with a type guard; `readStatusFormat` returns the format or the reason as an `Outcome`, as the repo's other steps that can fail do.
  - **Rejected:** `readCommandLine(args, flags)`, with positional parameters, which AGENTS.md's rule for two or more parameters makes one object.
  - **Rejected:** a callback form, `readCommandLine({ args, flags, read })`, that answers help and usage errors itself and hands `read` only the line, which saves each parser its early return but moves every command's own checks into a nested function.
  - **Rejected:** one shared table of `parseArgs` options, such as a single `--bundle` declaration each command spreads in, which would hide a command's flags from its own file.
- **A source file a change grows past 600 lines is split where a seam is clear, or flagged in the PR**, with its tests split beside it, and a new file starts under it; AGENTS.md states it as a code style rule, so an agent and a review pass read it.
  - A seam is a group of functions that read or do one thing apart from the rest, such as one command's flags, or a module's readers apart from its writers.
  - 600 is where the owner flagged files on PRs [#197] and [#199]: a new 619-line `src/check-history.ts`, and `src/options.ts`.
  - As of 2026-11-30, 16 files in `src/` and one in `scripts/` are past it. The six largest, and `src/cli.ts` beside the largest test file, `src/cli.test.ts`, each have an issue naming its seam, each its own PR:
    - [#216] for `src/git.ts`, and [#217] for `src/repo.ts`, both split as of 2026-12-02;
    - [#218] for `src/migrate-plan.ts`;
    - [#219] for `src/index-sync.ts`;
    - [#220] for `src/spec-rules.ts`;
    - [#221] for `src/house-rules.ts`;
    - [#222] for `src/cli.ts` and `src/cli.test.ts`.
  - The rest, each under 1,100 lines, split when a change grows them.
  - **Rejected:** 300 or 400 lines, which would split files with one concern that runs longer, such as the `SPEC_RULES` table, at about 450 lines alone.
  - **Rejected:** 1,000 lines, past which `src/options.ts` had already gone before anyone flagged it.
  - **Rejected:** ESLint's `max-lines` as a hard limit, which fails a file that has no clear seam, where a person should judge.
  - **Rejected:** splitting every file past the size in one PR, which would re-stamp most records at once and make one diff too large to review.

## Why

- A single entry point is the usual shape for a package of tools (`git`, `npm`, `pnpm`), and gives a place for `okf --help` to list them.
- Keeping the alias makes the new binary an addition, not a breaking change.
- Matching the prefix to the name typed keeps output traceable to the command that produced it, the reason the prefix exists.
- A file a reader can hold in their head keeps a PR's diff about the change, not about the rest of the file around it; the owner raised it twice in review before [#200].

## Links

- [#41], which settled one `okf` binary with `okf-verify` as its alias
- [#59], which added the OKF version to `okf --version`
- [#197], where the owner flagged a new 619-line `src/check-history.ts`
- [#199], where the owner flagged `src/options.ts`
- [#200], which split `src/options.ts` by command and set the 600-line size
- [#216], the split of `src/git.ts`
- [#217], the split of `src/repo.ts`
- [#218], the split of `src/migrate-plan.ts`
- [#219], the split of `src/index-sync.ts`
- [#220], the split of `src/spec-rules.ts`
- [#221], the split of `src/house-rules.ts`
- [#222], the split of `src/cli.ts` and `src/cli.test.ts`
- [#223], which moved the checks the parsers repeated into `src/options/shared.ts` and `src/options/status.ts`
- [#237], which made a flag's value of `-h` a usage error rather than a request for help
- [Which repo files a decision record cites in sources](record-sources.md)
- [Who verifies a record](who-verifies.md)
- [What `--yes` verifies, and how it exits](yes-selection.md)

[^okf-bin]: `src/okf-bin.ts`, the `okf` entry.

[^bin]: `src/bin.ts`, the `okf-verify` entry.

[^output]: `src/output.ts`, the prefixed output lines.

[^options-shared]: `src/options/shared.ts`, `readCommandLine` and the checks several parsers share.

[#41]: https://github.com/jjloneman/okf-tools/issues/41
[#59]: https://github.com/jjloneman/okf-tools/issues/59
[#197]: https://github.com/jjloneman/okf-tools/pull/197
[#199]: https://github.com/jjloneman/okf-tools/pull/199
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#216]: https://github.com/jjloneman/okf-tools/issues/216
[#217]: https://github.com/jjloneman/okf-tools/issues/217
[#218]: https://github.com/jjloneman/okf-tools/issues/218
[#219]: https://github.com/jjloneman/okf-tools/issues/219
[#220]: https://github.com/jjloneman/okf-tools/issues/220
[#221]: https://github.com/jjloneman/okf-tools/issues/221
[#222]: https://github.com/jjloneman/okf-tools/issues/222
[#223]: https://github.com/jjloneman/okf-tools/issues/223
[#237]: https://github.com/jjloneman/okf-tools/issues/237
