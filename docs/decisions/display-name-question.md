---
type: Decision
title: "How okf verify asks for a missing display name"
description: "An interactive okf verify whose signer has no okf.displayNames key asks once, after the checklist, with a suggested name from gh, package.json or git; the answer, or null for username only, is committed with the records, unless the config has other changes or can't be saved into."
tags:
  - actors
  - commits
  - config
  - okf-verify
  - prompts
sources:
  - id: apply
    resource: ../../src/apply.ts
    title: src/apply.ts, which writes and commits the config's edit with the records
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, whether the run asks for a display name
  - id: display-name-ask
    resource: ../../src/display-name-ask.ts
    title: src/display-name-ask.ts, the question and the config's edit
  - id: display-name-suggest
    resource: ../../src/display-name-suggest.ts
    title: src/display-name-suggest.ts, the suggested name
  - id: display-names
    resource: ../../src/display-names.ts
    title: src/display-names.ts, whether the map has a key for an actor
  - id: gh
    resource: ../../src/gh.ts
    title: src/gh.ts, which runs gh with no prompt and a time limit
  - id: interactive
    resource: ../../src/interactive.ts
    title: src/interactive.ts, where the question is asked
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-19T04:42:19Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-18T21:21:51Z" }
  - { by: "human:jjloneman", at: "2026-12-19T03:06:53Z" }
  - { by: "human:jjloneman", at: "2026-12-19T05:35:58Z" }
---

# How okf verify asks for a missing display name

A signer whose actor `okf.displayNames` leaves out signs with no display name (see [How a display name is shown beside a signer](display-names.md)), and nothing told them the setting exists. As of 2026-12-18, the first interactive `okf verify` asks once, as the owner settled in issue [#507].

## Decision

- **When it asks:** an interactive `okf verify` whose signer, `okf.verifiedBy` or `--by`, has no key in `okf.displayNames`, matched composed (NFC); a key that maps to `null` is a decision made, so it never asks again.[^display-names]
  - As of [#508], it doesn't ask while `okf.verifiedBy` is written in the old form `<scheme>:<id> (<name>)`, which already carries a name, so its answer would save a key under that whole string; as of [#521], `--by` in that form is refused before it could ask (see [Which actors can sign a record](actor.md)). `okf migrate-names` moves the name to `okf.displayNames` and the signer to its plain actor (see [How okf migrate-names moves a signer's name out of their actor](migrate-names.md)).[^config]
  - `--yes`, a run with no terminal, `--dry-run`, which needs `--yes`, and the GitHub sign-off never ask, and never guess: they write no display name for a signer the map leaves out.
- **Where in the run:** after the checklist and the diffs of what changed, before the note of files and the commit message and the confirm, so the note names the config file, and a run with nothing to sign never asks.[^interactive]
  - **Rejected:** asking at the start of the run, which asks when nothing needs signing and leaves the answer with nothing to be committed with.
- **The question is one text field**, prefilled with a suggestion the signer confirms or edits; an empty answer, or one of white space only, signs by username only and saves `null`.[^display-name-ask]
  - The answer is trimmed and composed (NFC), and held to the rule `okf.displayNames` holds a name to; a refused one is shown with the reason, and the field stays open.
  - Ctrl-C, Ctrl-D or Escape cancels the sign-off, as at the other prompts, and nothing is written.
  - **Rejected:** a choice between username only and a name, then a text field, which is two prompts for one answer.
- **The suggestion is the first of these that gives a name the rule accepts:**[^display-name-suggest]
  - the profile name of the GitHub account `gh` is signed in as, from `gh api user`, only when that login is the signer's actor's id, `human:<login>`, ignoring case; `gh` runs with its prompts off and a 2-second limit, so `gh` missing, signed out, offline, slow or with no profile name moves on;[^gh]
  - the `author` or a `contributors` entry in `package.json` whose email is `git config user.email`, ignoring case, in its string form, `"Name <email> (url)"`, or its object form, skipped when git has no email or `package.json` isn't a JSON object;
  - `git config user.name`;
  - nothing, an empty field.
  - **Rejected:** the GitHub name for any signer, which under `--by` naming someone else would suggest the name of the person at the keyboard; the other two sources describe that person too, but are only suggestions, and asking under `--by` is rare.
- **The answer is committed with the records, in the same commit**, through the plan's `configEdit`: the config file, `okf.config.json` or `package.json`, is written by `okf config`'s writer, and the commit message gains a line naming the setting.[^apply]
  - The config's edit is one more file in the sign-off's all-or-nothing write: re-read just before writing, so an edit saved while the prompt was open writes nothing; checked with git with the records; and rolled back with them when a write fails (see [How okf-verify writes and commits records](writes.md)).
  - **Rejected:** writing the config first, and signing with no name if that write failed, which needed a restore of its own and ran before every check the records get.
  - **Rejected:** committing the config separately, which makes two commits for one sign-off, and a failure between them leaves one without the other.
  - Under `--no-commit`, the config is written beside the records, and neither is committed.
  - When a hook rejects the commit, the config keeps the name on disk with the records, and the failure says so: a re-run finds the key and doesn't ask, so it commits the records left on disk but not the config, which is left for the signer to commit.[^apply]
- **A config with other uncommitted changes is never committed**, an untracked one included: the answer signs these records, the config is left as it was, and a line gives the `okf config displayNames set` command that saves it, with `--actor` naming the signer and each word quoted for a shell.[^display-name-ask]
  - So until the config is committed, the run asks again at each sign-off; committing someone's unrelated edits to the config with a sign-off would be worse.
- **A config it can't save into means no question:** with no config file, the run doesn't ask; with one `okf config` can't edit, a `package.json` that's a symlink, which the records' writer never writes through, or one git won't stage, such as an ignored file, or when `git status` fails for it, it warns why and signs with no name.[^display-name-ask]
  - **Rejected:** asking anyway with nowhere to save, which would ask at every sign-off.

## Why

- A display name only shows when the map has the signer, and a new signer never learns the map exists unless something asks; asking once, the first time it matters, puts it in front of them.
- Saving the answer in the repo's config, rather than outside the repo, keeps local and GitHub sign-offs writing the same name, since a sign-off from GitHub reads the map from the default branch.
- Committing it with the records keeps a sign-off one commit, as [How okf-verify writes and commits records](writes.md) keeps it.

## Consequences

- A sign-off from GitHub on the same pull request reads the map from the default branch, so it writes no name until the branch with the answer merges, and its renewal of a record signed here takes the name out again (see [How a display name is shown beside a signer](display-names.md)).
- A config in `package.json` has only `displayNames` rewritten inside its `okf` member, as `okf config` writes it, unless that member's first setting doesn't start a line of its own, such as one on one line, which is rewritten whole in the file's layout, so the sign-off's commit can carry that reformat too.
- A record whose own event the display name edit refuses, such as one beside a key that isn't plain text, was listed with no name and is refused at write time with the name, writing nothing, config included.

## Links

- [#507] — where the owner settled the question, its suggestions, and committing the answer with the sign-off.
- [#508] — not asking while the signer is written in the old form, which `okf migrate-names` moves.
- [#521] — refusing `--by` in the old form, so only `okf.verifiedBy` can still be in it.
- [How okf migrate-names moves a signer's name out of their actor](migrate-names.md)

[^apply]: `src/apply.ts`, which writes and commits the config's edit with the records.

[^config]: `src/config.ts`, `shouldAskDisplayName`, whether the run asks for a display name.

[^display-name-ask]: `src/display-name-ask.ts`, the question and the config's edit.

[^display-name-suggest]: `src/display-name-suggest.ts`, the suggested name.

[^display-names]: `src/display-names.ts`, `hasDisplayNameEntry`, whether the map has a key for an actor.

[^gh]: `src/gh.ts`, which runs `gh` with no prompt and a time limit.

[^interactive]: `src/interactive.ts`, where the question is asked.

[#507]: https://github.com/jjloneman/okf-tools/issues/507
[#508]: https://github.com/jjloneman/okf-tools/issues/508
[#521]: https://github.com/jjloneman/okf-tools/issues/521
