---
type: Decision
title: "How okf config lists and edits the config"
description: "okf config list prints every setting, unchecked and escaped, and the file it came from; okf config displayNames set, set --none and remove edit one actor's entry after the config passes okf verify's checks, matching the actor composed, and write it through the one writer okf init uses, committing nothing; every other setting but skip takes verbs by its shape, add and remove for a list or signers and set for a value or a rule's level, each checked by reading the planned file back as okf verify does before it's written."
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
  - id: config-edits
    resource: ../../src/config-edits.ts
    title: src/config-edits.ts, the edits of every other setting
  - id: config-write
    resource: ../../src/config-write.ts
    title: src/config-write.ts, the writer okf init and okf config share
  - id: options-config
    resource: ../../src/options/config.ts
    title: src/options/config.ts, the command's subcommands, flags and usage
  - id: options-config-settings
    resource: ../../src/options/config-settings.ts
    title: src/options/config-settings.ts, the other settings' verbs
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-19T04:42:19Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-18T21:21:42Z" }
  - { by: "human:jjloneman", at: "2026-12-19T03:06:53Z" }
  - { by: "human:jjloneman", at: "2026-12-19T04:48:18Z" }
---

# How okf config lists and edits the config

okf-tools had no command that edits its config: `okf init` writes `bundles`, `verifiedBy` and `skip` from its flags, and every other setting was edited by hand. `displayNames` ([#504]) changes whenever a signer joins or changes their name, so [#506] added `okf config`, with one subcommand per setting, starting with `list` and `displayNames`, and [#509] added the other settings.

## Decision

As of 2026-12-18, from `src/options/config.ts`[^options-config], `src/cli/config.ts`[^cli-config], `src/config-command.ts`[^config-command] and `src/config-write.ts`[^config-write]:

- **One subcommand per setting, named by the setting's exact key**, `okf config displayNames set <name>`, `set --none` and `remove`, with `--actor <actor>` for an entry other than `verifiedBy`'s.
  - Another spelling, such as `display-names` or `verifiedby`, is refused with the key to use.
  - **Rejected: a command for display names alone, `okf display-name`**, since each other hand-edited setting would need its own command later.
  - **Rejected: a generic `okf config set <path> <value>`, as `npm config` and `git config` have**, since actors hold colons and spaces that a path would have to escape, a value would need JSON typing to tell `null` from `"null"`, and it would write settings around the checks each one needs.
- **`okf config list` reads the config unchecked**, as `readOkfBlock` finds it, so a config `okf verify` would refuse can still be seen and fixed.
  - It prints each setting okf-tools reads, in order, as JSON or `not set`, then any other key, marked `(not an okf setting)`, under the file the config came from.
  - Every value is printed with each character `hasUnwritableCharacter` refuses as a `\u` escape, so a control or bidirectional character in a pull request's config can't reach the terminal raw.
  - With no config it says to run `okf init`, and exits `0`, since nothing failed; it never creates one.
- **An edit first reads the whole config as `okf verify` does**, with `readOkfConfig`, and refuses one it would refuse, for any setting, saying to fix it by hand and run `okf config` again, so it never writes over a config it can't read.
  - The actor, from `--actor` or `verifiedBy`, is held to the actor rule, and the name to `checkDisplayName`; a blank name points at `--none` rather than at writing `null` by hand.
  - As of [#521], `set` also refuses an actor written with a name after it, `<scheme>:<id> (<name>)`, which would become a key in the old form; `remove` still takes one, since it's how such a key, which `okf migrate-names` reports, is taken out (see [Which actors can sign a record](actor.md)).
  - With neither `--actor` nor `verifiedBy`, it names both ways to give an actor, as a run failure rather than a usage error, since the arguments were valid.
- **An entry is matched by its actor composed (NFC)**: an entry typed decomposed is replaced where it is, its key and name written composed, rather than a second entry added, which `checkDisplayNames` would refuse. Every other entry keeps its key, name and place.
  - The final map isn't checked again: every other entry passed `readOkfConfig`'s check, and the one written was just checked and its key matched composed, so a second check could never refuse it.
- **A `set` that changes nothing, or a `remove` of an entry that isn't there, writes nothing** and exits `0`, saying so.
- **One writer, shared with `okf init`**: `config-write.ts` holds the edit of whichever file holds the config, moved from `init-config.ts`, so both commands edit a file the same way.
  - It also holds `okf config`'s write of that one file, whose failure message says to restore the file from git if it was written in part; `okf init` still writes its several files in its own loop, which names the files written before a failure.
  - In `okf.config.json`, only the member an edit changes is rewritten, with `writeJsonMember`, so every comment outside it is kept; a comment inside it is lost, which the usage says.
  - In `package.json`, as of [#517], only the setting an edit changes is rewritten inside the `okf` member, with `writeNestedJsonMember`, so a nested value written on one line in another setting, such as a rule's options, keeps its line; the setting it edits is written whole in the file's layout, as in `okf.config.json`. The README and the usage say so.
    - An `okf` member whose first setting doesn't start a line of its own, one level in past its closing brace, such as one that's missing, empty or on one line, is still rewritten whole in the file's layout, since it has no setting lines to copy the layout from.
    - **Rejected: rewriting the whole `okf` member on every edit**, as before [#517], which spread every other setting's one-line value over several lines.
  - An empty map is written as `{}`, not as an object with a blank line inside it.
  - **Rejected: a second writer for `okf config`**, since `okf init`, `okf config` and the question `okf verify` asks in [#507] would then edit the same files two ways.
- **It commits nothing**, as `okf init` doesn't; the person reviews and commits the change.
- **A `package.json` reached through a symlink to outside the repo is refused** in words that fit any command, "okf writes only inside it", since `okf init` and `okf config` share the refusal.

### The other settings

As of 2026-12-18, [#509] added an edit for every other setting but `skip`, from `src/options/config-settings.ts`[^options-config-settings] and `src/config-edits.ts`[^config-edits]:

- **The verbs follow the setting's shape**, as the issue planned: `bundles` and `exclude`, lists, take `add` and `remove`; `signers`, a map from login to actor, takes `add <login> <actor>` and `remove <login>`; `drafts`, `style` and `verifiedBy`, single values, take `set`; and `rules` takes only `set <rule> off|warn|error`.
  - **`drafts` takes `set`**, since it holds one policy (`allow`, `block` or `warn`), not a list as the issue first sorted it.
    - **Rejected: `drafts add` and `remove`**, which would edit a list `drafts` doesn't hold.
  - **`skip` gets no verb**, since `okf init --skip` sets it; `okf config skip` says so, and that taking a part out is a hand edit.
    - **Rejected: `skip add` and `remove`**, which the issue left out of scope, and which would give `skip` two writers.
  - **`--actor` and `--none` go with `displayNames` only**, and any other setting refuses them.
  - **A rule's options are edited by hand**, so `rules set` takes a level alone; `issue-links`, `key-order` and `tags-vocabulary` need options, so a bare level for them is refused until the file gives them, which the usage says.
- **Every edit is checked the same way**: it plans the setting's whole new value, writes the file's planned text in memory, and reads it back with `readOkfConfig`, writing the file only when that passes, so it refuses what reading the setting would refuse, with the reader's message, and leaves the file as it was.
  - A value it can say more about is checked first, for a message that names the fault: an actor for `verifiedBy` or `signers`, with the actor rule, and, as of [#521], refused when it's written with a name after it, even the value already held; a login, with GitHub's login rule, `isLogin`; and a rule's name, refused in the reader's words, so `extends` is never taken for a rule.
  - **Rejected: a check per setting, beside the reader's**, which could drift from what `okf verify` accepts.
- **A bundle is stored from the repo root**, wherever the command runs, through `resolveBundleDirs`, as `okf init --bundle` stores it, so `add` needs the folder to exist inside the repo; the repo root is stored as `.`.
  - **`remove` matches a path as written**, resolved from where it runs and compared with each listed bundle resolved the same way (composed, NFC), with no test that it exists, so a folder already deleted can still be taken out.
  - **Both compare paths composed (NFC) with their case kept**, as every okf reader compares bundle folders, so `add` of a folder listed in a spelling git doesn't use, which only a hand edit writes, adds git's spelling beside it; fixing that spelling is a hand edit. An empty folder argument is refused, rather than read as the folder the command runs from.
  - **The last bundle can't be removed**, since `okf verify` reads no config without one.
  - **Rejected: resolving `remove`'s folder on disk**, which would refuse a bundle whose folder is gone, the one most likely to be removed.
  - `okf init --check` notes `.gitattributes` out of date after a bundle changes, as probed, so both say to run `okf init` after, unless `skip` lists `merge-driver`. `okf init --check` doesn't judge a setting's value, so nothing here leans on it for that.
- **A glob is stored as typed**, one per `exclude add`, from the repo root wherever the command runs; the usage says to quote it, so the shell doesn't expand it.
- **A login matches whatever its case**, as GitHub's do and as `findSigner` reads them: `signers add` with the same actor writes nothing, and with another actor is refused, naming the listed spelling and `signers remove`, so a sign-off's actor never changes by accident.
  - **Rejected: replacing the listed actor**, which would change whose sign-off a login gives without a step that says so.
  - The actor is written composed (NFC), and so is `verifiedBy`'s.
  - Its done line says a sign-off on GitHub reads `signers` from the default branch, so the edit counts there once merged.
- **`rules set` sets one rule's level over whatever is there**: over a preset named alone it writes `{ "extends": <preset>, <rule>: <level> }`; over `[level, { options }]` it keeps the options; and `off` is written, not deleted, so a preset can't turn the rule back on.
  - It writes nothing when the rules would read the same after, such as `off` for a rule nothing turns on.
  - **Rejected: deleting a rule's key for `off`**, which a preset would then turn back on.
- **An edit that changes nothing writes nothing** and exits `0`, as for `displayNames`: a list item already there or not there, a value already set, a signer already listed.
- **`signers` and `verifiedBy` say who signs off**, so `okf guide` tells an agent to run any of these edits only when the person asks, with their values, and never to put its own name or actor in either.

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
- [#509], which added the other settings' edits
- [#517], which rewrites only the edited setting inside `package.json`'s `okf` member
- [#521], which refuses an actor written with a name after it
- [How a display name is shown beside a signer](display-names.md)
- [Where okf-tools reads its settings: okf.config.json or package.json](config-file.md)
- [What `okf init` writes, and how it keeps the agent block current](init.md)

[^cli-config]: `src/cli/config.ts`, the command's runner.

[^config-command]: `src/config-command.ts`, `list` and the `displayNames` edits.

[^config-edits]: `src/config-edits.ts`, the edits of every other setting.

[^config-write]: `src/config-write.ts`, the writer `okf init` and `okf config` share.

[^options-config]: `src/options/config.ts`, the command's subcommands, flags and usage.

[^options-config-settings]: `src/options/config-settings.ts`, the other settings' verbs.

[#504]: https://github.com/jjloneman/okf-tools/issues/504
[#505]: https://github.com/jjloneman/okf-tools/issues/505
[#506]: https://github.com/jjloneman/okf-tools/issues/506
[#507]: https://github.com/jjloneman/okf-tools/issues/507
[#509]: https://github.com/jjloneman/okf-tools/issues/509
[#517]: https://github.com/jjloneman/okf-tools/issues/517
[#521]: https://github.com/jjloneman/okf-tools/issues/521
