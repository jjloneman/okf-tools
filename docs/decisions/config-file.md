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
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-18T13:10:00Z" }
verified: { by: "human:jjloneman", at: "2026-12-18T21:21:44Z" }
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
  - A new `okf.config.json` names its JSON Schema first, in `$schema`, at jsDelivr by the running release's major and minor version, so a patch release keeps the URL; a build that isn't a published release, such as one run from source, writes none, since its version may not be on npm.
    - Adapted from the issue, which also gave a `./node_modules/@jjloneman/okf-tools/schema.json` path when `package.json` lists okf-tools: `okf init` creates `okf.config.json` only in a repo with no `package.json`, so that case never arises.
    - **Rejected:** a URL pinned to the exact version, which `--check` would call stale after every release.
  - **`okf init --git-config-only`, which an install runs, never fails it**: with both files defined or either unreadable, it says why, sets nothing, and exits 0[^init-skip].
  - `okf init --check` and `--list` report both defined as they report any config they can't read: `--check` fails, and `--list` names it as its `problem`, with no change to the report's shape.
- **`schema.json`, a JSON Schema of every setting, ships in the package**, built from the constants the reader checks against, the settings' list, the house rules and their options, the draft policies, the entry styles and the `okf init` parts, so the two can't drift; a test fails when the committed file differs[^config-schema].
  - It sets `allowComments` and `allowTrailingCommas`, so an editor doesn't flag them, and allows `$schema`, which okf-tools ignores.
  - Its top level is open, as the reader ignores an unknown key.
  - **Rejected:** a validator such as ajv as a dev dependency to check the schema against the parser, which the 7-day floor delays; one table of the reader's own constants serves.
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

## Links

- [Issue #505][#505], which added `okf.config.json`
- [Issue #504][#504], whose `okf.displayNames` lives in either place

[^okf-block]: `src/okf-block.ts`, `readOkfBlock`, the one rule for which file holds the settings, and `describeSetting`, which names a setting as its file spells it.

[^jsonc]: `src/jsonc.ts`, `parseJsonc` and `tokenizeJsonc`.

[^config-files]: `src/config-files.ts`, `readConfigFiles` and `readConfigFilesToWrite`, the strict read of `okf.config.json`.

[^github-config]: `src/github-config.ts`, `readConfigFilesAt`, both files at a ref.

[^init-config]: `src/init-config.ts`, `planConfig` and `describeSchemaUrl`.

[^json-member]: `src/json-member.ts`, `writeJsonMember`, on the shared tokenizer.

[^init-skip]: `src/init-skip.ts`, `readRunSkips`, which reads the config under `--git-config-only` and says why it can't.

[^config-schema]: `src/config-schema.ts`, `buildConfigSchema`, and its test against `schema.json`.

[#504]: https://github.com/jjloneman/okf-tools/issues/504
[#505]: https://github.com/jjloneman/okf-tools/issues/505
