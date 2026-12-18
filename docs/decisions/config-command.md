---
type: Decision
title: "How okf config lists and edits the config"
description: "okf config list prints every setting, unchecked and escaped, and the file it came from; okf config displayNames set, set --none and remove edit one actor's entry after the config passes okf verify's checks, matching the actor composed, and write it through the one writer okf init uses, committing nothing; other settings are edited by hand for now."
tags:
  - actors
  - cli
  - config
  - encoding
  - json
  - okf-config
  - okf-init
  - package-json
  - refusals
  - validation
sources:
  - id: cli-config
    resource: ../../src/cli/config.ts
    title: src/cli/config.ts, the command's runner
  - id: config-command
    resource: ../../src/config-command.ts
    title: src/config-command.ts, list and the displayNames edits
  - id: config-write
    resource: ../../src/config-write.ts
    title: src/config-write.ts, the writer okf init and okf config share
  - id: options-config
    resource: ../../src/options/config.ts
    title: src/options/config.ts, the command's subcommands, flags and usage
status: draft
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-18T13:36:37Z" }
---

# How okf config lists and edits the config

okf-tools had no command that edits its config: `okf init` writes `bundles`, `verifiedBy` and `skip` from its flags, and every other setting was edited by hand. `displayNames` ([#504]) changes whenever a signer joins or changes their name, so [#506] added `okf config`, with one subcommand per setting, starting with `list` and `displayNames`; the other settings follow in [#509].

## Decision

As of 2026-12-18, from `src/options/config.ts`[^options-config], `src/cli/config.ts`[^cli-config], `src/config-command.ts`[^config-command] and `src/config-write.ts`[^config-write]:

- **One subcommand per setting, named by the setting's exact key**, `okf config displayNames set <name>`, `set --none` and `remove`, with `--actor <actor>` for an entry other than `verifiedBy`'s.
  - Another spelling, such as `display-names`, is refused with the key to use, and a setting it can't edit yet says to edit it by hand and check it with `okf config list`.
  - **Rejected: a command for display names alone, `okf display-name`**, since each other hand-edited setting would need its own command later.
  - **Rejected: a generic `okf config set <path> <value>`, as `npm config` and `git config` have**, since actors hold colons and spaces that a path would have to escape, a value would need JSON typing to tell `null` from `"null"`, and it would write settings around the checks each one needs.
- **`okf config list` reads the config unchecked**, as `readOkfBlock` finds it, so a config `okf verify` would refuse can still be seen and fixed.
  - It prints each setting okf-tools reads, in order, as JSON or `not set`, then any other key, marked `(not an okf setting)`, under the file the config came from.
  - Every value is printed with each character `hasUnwritableCharacter` refuses as a `\u` escape, so a control or bidirectional character in a pull request's config can't reach the terminal raw.
  - With no config it says to run `okf init`, and exits `0`, since nothing failed; it never creates one.
- **An edit first reads the whole config as `okf verify` does**, with `readOkfConfig`, and refuses one it would refuse, for any setting, saying to fix it by hand and run `okf config` again, so it never writes over a config it can't read.
  - The actor, from `--actor` or `verifiedBy`, is held to the actor rule, and the name to `checkDisplayName`; a blank name points at `--none` rather than at writing `null` by hand.
  - With neither `--actor` nor `verifiedBy`, it names both ways to give an actor, as a run failure rather than a usage error, since the arguments were valid.
- **An entry is matched by its actor composed (NFC)**: an entry typed decomposed is replaced where it is, its key and name written composed, rather than a second entry added, which `checkDisplayNames` would refuse. Every other entry keeps its key, name and place.
  - The final map isn't checked again: every other entry passed `readOkfConfig`'s check, and the one written was just checked and its key matched composed, so a second check could never refuse it.
- **A `set` that changes nothing, or a `remove` of an entry that isn't there, writes nothing** and exits `0`, saying so.
- **One writer, shared with `okf init`**: `config-write.ts` holds the edit of whichever file holds the config, moved from `init-config.ts`, so both commands edit a file the same way.
  - It also holds `okf config`'s write of that one file, whose failure message says to restore the file from git if it was written in part; `okf init` still writes its several files in its own loop, which names the files written before a failure.
  - In `okf.config.json`, only the `displayNames` member is rewritten, with `writeJsonMember`, so every comment outside it is kept; a comment inside it is lost, which the usage says.
  - In `package.json`, the whole `okf` member is rewritten, as `okf init` writes it, so a nested value written on one line there, such as a rule's options, comes back one key per line. The README and the usage say so.
  - An empty map is written as `{}`, not as an object with a blank line inside it.
  - **Rejected: a second writer for `okf config`**, since `okf init`, `okf config` and the question `okf verify` asks in [#507] would then edit the same files two ways.
- **It commits nothing**, as `okf init` doesn't; the person reviews and commits the change.
- **A `package.json` reached through a symlink to outside the repo is refused** in words that fit any command, "okf writes only inside it", since `okf init` and `okf config` share the refusal.

## Why

- A command catches a typo a hand edit only shows at the next `okf verify`, and checks the name against the same rules a sign-off does.
- Reading unchecked for `list` and checked for an edit keeps both useful: a broken config can be seen, but never written over.
- Matching composed follows the actor rule, which compares actors composed, so the command can't write the duplicate the reader refuses.
- One writer keeps every command's edit of a file the same, comments and layout included.

## Links

- [#506], which asked for `okf config`, its `list` and its `displayNames` edits
- [#504], which added `displayNames` and its rules
- [#505], which moved the config to `okf.config.json` as well as `package.json`
- [#507], whose question in `okf verify` writes through the same writer
- [#509], which adds the other settings
- [How a display name is shown beside a signer](display-names.md)
- [Where okf-tools reads its settings: okf.config.json or package.json](config-file.md)
- [What `okf init` writes, and how it keeps the agent block current](init.md)

[^cli-config]: `src/cli/config.ts`, the command's runner.

[^config-command]: `src/config-command.ts`, `list` and the `displayNames` edits.

[^config-write]: `src/config-write.ts`, the writer `okf init` and `okf config` share.

[^options-config]: `src/options/config.ts`, the command's subcommands, flags and usage.

[#504]: https://github.com/jjloneman/okf-tools/issues/504
[#505]: https://github.com/jjloneman/okf-tools/issues/505
[#506]: https://github.com/jjloneman/okf-tools/issues/506
[#507]: https://github.com/jjloneman/okf-tools/issues/507
[#509]: https://github.com/jjloneman/okf-tools/issues/509
