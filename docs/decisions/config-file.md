---
type: Decision
title: "Where okf-tools reads its settings: okf.config.json or package.json"
description: "A repo keeps its okf settings in okf.config.json, JSON with comments with a shipped JSON Schema, or in the okf key of package.json, never both; every reader, local and on GitHub, resolves the two files' states through one function, and okf init writes whichever the repo uses."
tags:
  - config
  - encoding
  - json
  - okf-init
  - okf-sign-off
  - package-json
  - refusals
  - validation
sources:
  - id: config-files
    resource: ../../src/config-files.ts
    title: src/config-files.ts, which reads both files in a checkout
  - id: config-schema
    resource: ../../src/config-schema.ts
    title: src/config-schema.ts, the JSON Schema built from the reader's constants
  - id: github-config
    resource: ../../src/github-config.ts
    title: src/github-config.ts, which reads both files at a ref on GitHub
  - id: init-config
    resource: ../../src/init-config.ts
    title: src/init-config.ts, where okf init writes the config
  - id: init-skip
    resource: ../../src/init-skip.ts
    title: src/init-skip.ts, which reads okf.skip for okf init, under --git-config-only too
  - id: json-member
    resource: ../../src/json-member.ts
    title: src/json-member.ts, the position-based edit of one member
  - id: jsonc
    resource: ../../src/jsonc.ts
    title: src/jsonc.ts, JSON with comments and its tokenizer
  - id: okf-block
    resource: ../../src/okf-block.ts
    title: src/okf-block.ts, the one rule for which file holds the settings
  - id: unknown-settings
    resource: ../../src/unknown-settings.ts
    title: src/unknown-settings.ts, which finds each key that isn't a setting
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-28T08:42:45Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-19T04:48:18Z" }
  - { by: "human:jjloneman", at: "2026-12-25T06:06:04Z" }
  - { by: "human:jjloneman", at: "2026-12-25T08:02:19Z" }
  - { by: "human:jjloneman", at: "2026-12-28T09:55:04Z" }
---

# Where okf-tools reads its settings: okf.config.json or package.json

As of 2026-12-18, okf-tools read its settings only from the `okf` key of `package.json`, so a repo without Node had to add a `package.json` just for okf-tools, and `okf init` refused a repo with none (issue [#505]). This decision adds a second place, `okf.config.json`, and keeps the first.

## Decision

As of 2026-12-18:

- **The settings live in one of two places, never both**[^okf-block]:
  - `okf.config.json` at the repo root, its top-level keys the settings, under the names the `okf` key uses without the `okf.` prefix;
  - the `okf` key of `package.json`, as before.
  - **Both defined is an error** that names both files and says to keep one, for every command and for the GitHub sign-off alike. An `okf` key counts when it's present at all, even as `{}` or `null`; a `package.json` with no `okf` key doesn't.
  - Neither: no settings, so flags alone configure a run, as before.
  - **Rejected:** one place winning over the other, or the two merging: a setting edited in the losing place would do nothing, silently, and for `okf.signers` that could keep a removed signer signing.
- **The file is named `okf.config.json`, and the key stays `okf`**, after the `okf` command people type, settled with the owner on 2026-12-18.
  - **Rejected:** `okf-tools` as the key and `okf-tools.config.json`, which guard against another OKF tool claiming `okf`, though the command already claims it.
  - **Rejected:** a search over many names, as Prettier does, which gives every reader more paths and no clear winner.
- **It holds data only: JSON with comments**, `//` and `/* */` comments and trailing commas[^jsonc].
  - The GitHub sign-off reads the config through GitHub's API at the default branch, with no checkout, and never runs the pull request's code ([How a record is signed off from GitHub](sign-off-from-github.md)); a config that runs code can't be read that way.
  - **Rejected:** `okf.config.ts`, or any JS config: the sign-off would run a file the pull request controls, holding a token that can commit.
  - **Rejected:** `okf.config.ts` for local commands with `signers` and `displayNames` in JSON, which splits one config over two files.
  - **Rejected:** YAML, whose anchors and indentation make a position-based edit harder, and JSON5, which fewer editors and schema tools support.
- **It's read by blanking each comment and trailing comma to spaces, keeping every offset, then calling `JSON.parse`**, so duplicate keys, escapes and numbers read exactly as in `package.json`.
  - A comma counts as trailing only after a value, so `[,]` stays an error.
  - A leading byte order mark is accepted, as an editor on Windows may write one, and kept on a write.
  - An empty file, or one of only comments, holds no object, and says so.
  - **Rejected:** a JSON-with-comments parser of its own that builds values, which would read a duplicate key or a number differently from `package.json`.
- **One pure function, `readOkfBlock`, takes both files' states and gives the settings and the file they came from**[^okf-block]; every reader, in a checkout[^config-files] and on GitHub[^github-config], reads the two files and passes them in, so all give one verdict.
  - A file is absent, read, or unreadable with a reason; either file unreadable refuses, before the both-defined check, so an outage or a bad file can't pass for an absent one.
  - On GitHub a 404 is absent, and any other failure leaves the config unread; the two files are read at once.
  - **`okf.config.json` is read strictly in both places**: a regular file, not a symlink, of 1 megabyte or less, GitHub's contents limit, in valid UTF-8, as GitHub's reader already refused the rest, so a local run and a GitHub one agree.
  - `package.json` keeps its local reading, a symlink followed, so a repo that reads today still reads.
  - **Rejected:** each adapter keeping its own rules for `okf.config.json`, which would let a symlinked file pass locally and fail on GitHub.
- **A message names a setting as the repo's own file spells it**, such as `` `bundles` in okf.config.json `` or `` `okf.bundles` in package.json ``, and both when neither file holds settings yet. Text that ships the same to every repo, such as `--help`, the guide, the agent block and the skills, says `` `bundles` in the okf config ``.
- **`okf init` writes the config where the repo keeps it**[^init-config]: `okf.config.json` when there is one, else the `okf` key of `package.json`, else a new `okf.config.json` in a repo with no `package.json`.
  - Its edit is by position, as before, on the tokenizer the reader uses[^json-member], so every comment, escape and blank line around the setting it changes is kept, and a comment can never move a member's bounds.
  - A new `okf.config.json` names its JSON Schema first, in `$schema`, at jsDelivr by the running release's major and minor version, so a patch release keeps the URL; a build that isn't a published release, such as one run from source, writes none, since its version may not be on npm, and, as of 2026-12-25, neither does a prerelease, such as `1.0.0-rc.1`, which jsDelivr's `@1.0` doesn't resolve to ([#555]).
    - Adapted from the issue, which also gave a `./node_modules/@jjloneman/okf-tools/schema.json` path when `package.json` lists okf-tools: `okf init` creates `okf.config.json` only in a repo with no `package.json`, so that case never arises.
    - **Rejected:** a URL pinned to the exact version, which `--check` would call stale after every release.
  - **As of 2026-12-25, `okf init` moves an existing `okf.config.json`'s `$schema` to the running release's major and minor version, and `okf init --check` fails on one that's behind** ([#555]); until then it never touched the URL after writing it, so a repo that updated okf-tools kept the old minor version's schema until someone edited it by hand, and no check said so.
    - Only that member's value changes, by position, with any flag's setting in the same write; one function, `readSchemaState`, judges the URL for both, so `--check` fails on the `$schema` exactly when `okf init` would move it. `okf init` says so in a line of its own, naming both releases, before the file's `Updated` line, which says only that the file changed.
    - **It moves only a URL in the exact form `okf init` writes**: jsDelivr's, for `@jjloneman/okf-tools@<major>.<minor>/schema.json`, the two numbers without leading zeros and nothing before or after, judged on the value as JSON reads it. Any other `$schema` was chosen by the owner and is left alone: a local path, another host, a tag such as `@latest`, a major version alone, a query string, or a value that isn't a string.
    - **An exact version, such as `@0.9.0`, counts as chosen by the owner and is left alone**, settled with the owner on 2026-12-25: `okf init` never writes one, so one in a file was typed by hand, to hold the editor to one release's schema.
      - **Rejected:** moving it to the running release's exact version: `--check` would then call it stale after every patch release, the reason a new file gets no exact version, and it overwrites a version someone typed on purpose.
      - **Rejected:** moving it to the major-and-minor form, which silently drops the pin the owner chose.
    - **It moves forward only: an older okf-tools never moves a newer `$schema` back**, settled with the owner on 2026-12-25. The versions are compared as whole numbers, major then minor, so `0.10` is later than `0.9`; a URL for a later release than the one running is kept, and `--check` passes it without a line.
      - **Rejected:** any okf-tools setting `$schema` to its own version, an older one included: a machine with an old install would move the line back and the next one forward again, and each one's `okf init --check` would fail on the other's file.
      - **Rejected:** `--check` failing on a newer `$schema`: the fix is to update okf-tools, which `--check` already asks through the workflow callers' pins, and the editor's checks are right for the newer release.
    - A build that isn't a published release, or a prerelease, moves nothing and checks nothing, as it writes no `$schema` in a new file: both read the running release's URL from `describeSchemaUrl`, so a move and a new file never differ.
    - A major-and-minor URL typed by hand, to stay on an earlier release, can't be told from one `okf init` wrote, so it's moved too; an exact version is the way to hold one release's schema.
    - A config with no `$schema` gets none, since the owner may have left it out, and settings under `package.json`'s `okf` key have none to move.
    - As of 2026-12-28, `okf init --list` reports a `$schema` that's behind too, judged by `readSchemaState` as well ([#560]); until then `--check` alone did. See [What `okf init` writes](init.md) for the part it has there.
  - **`okf init --git-config-only`, which an install runs, never fails it**: with both files defined or either unreadable, it says why, sets nothing, and exits 0[^init-skip].
  - `okf init --check` and `--list` report both defined as they report any config they can't read: `--check` fails, and `--list` names it as its `problem`, with no change to the report's shape.
- **`schema.json`, a JSON Schema of every setting, ships in the package**, built from the constants the reader checks against, the settings' list, the house rules and their options, the draft policies, the entry styles and the `okf init` parts, so the two can't drift; a test fails when the committed file differs[^config-schema].
  - It sets `allowComments` and `allowTrailingCommas`, so an editor doesn't flag them, and allows `$schema`, which is no setting: every reader ignores it, and only `okf init` reads it, to keep it current.
  - As of 2026-12-25, its top level is closed, `additionalProperties: false`, with `$schema` still listed, so an editor flags a key that isn't a setting as it's typed ([#546]); before, it was open, as the reader ignored an unknown key.
  - **Rejected:** a validator such as ajv as a dev dependency to check the schema against the parser, which the 7-day floor delays; one table of the reader's own constants serves.
- **A key that isn't a setting is ignored, and `okf check` warns about it**, as of 2026-12-25, settled with the owner in [#546], which reversed [#505]'s choice to ignore one without a word[^unknown-settings].
  - With `"rulez": "recommended"` and `"verifiedby": "human:o"`, `okf check` printed `0 errors, 0 warnings` with no house rule on, and only `okf config list`, which marks such a key `(not an okf setting)`, showed why.
  - The finding is `C001`, `unknown-setting`, a warning, the first of a `C` family for the config, as `T` is the trust rules' and `H` the house rules' ([How okf check numbers, ranks and reports its rules](check-rules.md)); so `--strict` fails on it, and a plain run doesn't.
  - Its path is the file that holds the config, and its line the key's own, found on the tokenizer the reader uses, each key decoded as JSON, so an escaped key and a `package.json` that gives `okf` twice read as the reader reads them. It comes before the bundles' findings, in the text, the annotations and the JSON report, whose shape doesn't change; `filesChecked` still counts Markdown files alone.
  - It's reported on every `okf check` run that reads a config, under `--changed` and `--bundle` too, since the key is ignored whatever the run checks; `--fix` leaves it, since the closest setting is a guess.
  - **It names the closest setting only when the key is close enough to be a misspelling**: the fewest edits away, compared without case, when that's at most a quarter of the setting's length, never under one edit nor over two. So `rulez` names `rules` and `verifiedby` names `verifiedBy`, and `include` never names `exclude`, its opposite.
    - **Rejected:** a flat limit of two edits, which names `exclude` for `include` and `style` for `type`.
  - `$schema` is no finding in `okf.config.json`, where the reader drops it; under `package.json`'s `okf` key it is one, since no editor reads it there.
  - **A command that stops with `No bundles` names each key that isn't a setting**, after the refusal, since a misspelled `bundles` leaves the run nothing to check, so it would stop before any finding: `okf check`, and every other command run in a checkout that needs a bundle, such as `okf status` and `okf verify`, and, as of 2026-12-25, `okf init` ([#555]), though not `okf init --check`, which words its own refusal for `.gitattributes`; the GitHub sign-off, which reads the config through the API, words its own refusal and names none.
    - **Rejected:** naming only a key whose closest setting is `bundles`: a swapped pair of letters, such as `bundels`, is two edits away, so it named nothing.
  - Beyond that refusal, only `okf check` warns: `okf verify`, `okf status`, `okf hook`, `okf init` and the GitHub sign-off read the same config as before, and `okf config list` keeps its mark.
  - **Rejected:** keep ignoring an unknown key, as [#505] chose, so a later release's setting never trips an older okf-tools: a misspelled `rules` then turns every house rule off without a word.
  - **Rejected:** an error, which refuses the config: a repo on an older okf-tools whose config names a newer setting would stop working, where a warning only fails `--strict`.
  - **Rejected:** warn in `okf check` and leave the schema's top level open: an editor would accept a name `okf check` warns about.
  - **Rejected:** print the warning on stderr, outside the report: a JSON reader would never see it, and `--strict` would fail with `0 warnings` in the summary.
  - **Rejected:** warn from every command that reads the config: `okf verify` and the sign-off would print a line no one can act on there.
- **For settings under `package.json`'s `okf` key, the README points to `okf.config.json` as the way to get checks in an editor**, settled with the owner in [#546]; `okf check` warns about a misspelled key in either file.
  - **Rejected:** listing the `okf` key with SchemaStore, whose `package.json` schema editors already load: it's a pull request to another project, which then holds a copy of the settings that every later setting must be sent to again.
- **A workflow caller pinned to an older release needs no version check**: `okf init --check` already fails a caller whose pin differs from the installed release, and an older release finds no settings in `okf.config.json` and refuses rather than reading stale ones. The README says to bump the callers before moving the config.
  - Adapted from the issue, which asked `--check` and `--list` to fail that pairing: the first release that reads the file isn't known when the check is written, and a caller someone wrote by hand can't be checked.

## Why

- A repo without Node shouldn't need a `package.json` only to hold okf-tools' settings.
- One place at a time, refused when both are set, means a setting someone edits is always the one that counts.
- Data only keeps the GitHub sign-off from ever running a pull request's code.
- One resolve function, with the adapters holding only how a file is read, means a checkout and GitHub can't disagree about which config is in force.

## Consequences

- The merge driver, the Claude Code hook and the reusable workflows still run okf-tools as a repo installs it, so a repo without a package manager gets the config but not those.
- Changing the shipped text that named `package.json`, in the agent block and the skills, makes every repo's `okf init --check` report them stale until `okf init` runs again.
- A setting added later goes in `OKF_SETTINGS` and in `config-schema.ts`, and `pnpm run schema` rewrites `schema.json`.
- A repo that runs `okf check --strict`, as a caller of `okf-check.yml` with `strict: true` does, fails on a stray key once it moves to the release with `C001`, until the key is fixed or removed.
- With the schema's top level closed, a `$schema` URL left at an older minor version flags a setting a later one adds, until the URL moves, which `okf init` does after an upgrade.
- A repo whose CI runs `okf init --check` fails after it updates okf-tools across a minor version until `okf init` runs, for the `$schema` as for the agent block and the callers.

## Links

- [Issue #505][#505], which added `okf.config.json`
- [Issue #504][#504], whose `okf.displayNames` lives in either place
- [Issue #546][#546], which made a key that isn't a setting a warning, closed the schema's top level, and chose the README's pointer over SchemaStore
- [Issue #555][#555], where `okf init` came to move a config's `$schema` to the running release, forward only and never an exact version, and to name a key that isn't a setting when it finds no bundles
- [Issue #560][#560], where `okf init --list` came to report a `$schema` that's behind

[^okf-block]: `src/okf-block.ts`, `readOkfBlock`, the one rule for which file holds the settings, and `describeSetting`, which names a setting as its file spells it.

[^jsonc]: `src/jsonc.ts`, `parseJsonc` and `tokenizeJsonc`.

[^config-files]: `src/config-files.ts`, `readConfigFiles` and `readConfigFilesToWrite`, the strict read of `okf.config.json`.

[^github-config]: `src/github-config.ts`, `readConfigFilesAt`, both files at a ref.

[^init-config]: `src/init-config.ts`, `planConfig`, `describeSchemaUrl`, `readSchemaState` and `checkSchema`.

[^json-member]: `src/json-member.ts`, `writeJsonMember`, on the shared tokenizer.

[^init-skip]: `src/init-skip.ts`, `readRunSkips`, which reads the config under `--git-config-only` and says why it can't.

[^config-schema]: `src/config-schema.ts`, `buildConfigSchema`, and its test against `schema.json`.

[^unknown-settings]: `src/unknown-settings.ts`, `findUnknownSettings`, `findClosestSetting` and `listConfigFindings`.

[#504]: https://github.com/jjloneman/okf-tools/issues/504
[#505]: https://github.com/jjloneman/okf-tools/issues/505
[#546]: https://github.com/jjloneman/okf-tools/issues/546
[#555]: https://github.com/jjloneman/okf-tools/issues/555
[#560]: https://github.com/jjloneman/okf-tools/issues/560
