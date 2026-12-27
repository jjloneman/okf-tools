---
type: Decision
title: "How okf migrate-names moves a signer's name out of their actor"
description: "okf migrate-names rewrites every verified event's by from <scheme>:<id> (<name>) to the plain actor beside x-okf-display-name, keeping its at, adds the name to displayNames and drops it from verifiedBy and signers, leaving for the signer an actor written with two names, an event that already names another, or a record it can't edit; okf check and okf diff read the old form as its plain actor when they pair a sign-off across two copies, so the move signs off and re-stamps nothing."
tags:
  - actors
  - config
  - frontmatter
  - okf-check
  - okf-diff
  - okf-migrate-names
  - refusals
  - verification
sources:
  - id: cli-migrate-names
    resource: ../../src/cli/migrate-names.ts
    title: src/cli/migrate-names.ts, the command's runner
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, whether okf verify asks for a display name
  - id: migrate-names
    resource: ../../src/migrate-names.ts
    title: src/migrate-names.ts, the command's run, output and write
  - id: migrate-names-plan
    resource: ../../src/migrate-names-plan.ts
    title: src/migrate-names-plan.ts, the plan across every record and the config
  - id: migrate-names-records
    resource: ../../src/migrate-names-records.ts
    title: src/migrate-names-records.ts, a record's scan and its edit
  - id: named-actor
    resource: ../../src/named-actor.ts
    title: src/named-actor.ts, the old form and its plain actor
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: options-migrate-names
    resource: ../../src/options/migrate-names.ts
    title: src/options/migrate-names.ts, the command's flags and usage
  - id: sign-off-commit
    resource: ../../src/sign-off-commit.ts
    title: src/sign-off-commit.ts, which commit set a record's sign-off
  - id: sign-off-diff
    resource: ../../src/sign-off-diff.ts
    title: src/sign-off-diff.ts, what changed since a sign-off
  - id: sign-off-diffs
    resource: ../../src/sign-off-diffs.ts
    title: src/sign-off-diffs.ts, what changed in each record since its sign-off
  - id: source-rules
    resource: ../../src/source-rules.ts
    title: src/source-rules.ts, T007's sign-off pairs
  - id: trust-events
    resource: ../../src/trust-events.ts
    title: src/trust-events.ts, T006's base match
  - id: uncommitted-sign-offs
    resource: ../../src/uncommitted-sign-offs.ts
    title: src/uncommitted-sign-offs.ts, a sign-off on disk HEAD lacks
status: stable
generated: { by: "claude-code/claude-opus-5-6", at: "2026-12-27T18:52:47Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-18T21:22:18Z" }
  - { by: "human:jjloneman", at: "2026-12-25T13:20:46Z" }
  - { by: "human:jjloneman", at: "2026-12-19T05:34:19Z" }
  - { by: "human:jjloneman", at: "2026-12-27T19:14:33Z" }
---

# How okf migrate-names moves a signer's name out of their actor

As of 2026-12-18, a sign-off writes the signer's name beside their actor, as `x-okf-display-name`, from `okf.displayNames` (see [How a display name is shown beside a signer](display-names.md)). Repos that signed before that often wrote the name into the actor instead, as `by: "human:ana-lima (Ana Lima)"`, which `okf check --strict` fails as `W103` in every event, history included, since OKF v0.3 §7 gives an actor no spaces[^okf-spec]. `okf migrate-names` moves those names out, once, in every record (issue [#508]).

## Decision

As of 2026-12-18, from `src/migrate-names.ts`[^migrate-names], `src/migrate-names-plan.ts`[^migrate-names-plan] and `src/migrate-names-records.ts`[^migrate-names-records]:

- **A command of its own, `okf migrate-names`**[^options-migrate-names][^cli-migrate-names], beside `okf migrate`.
  - **Rejected:** a mode of `okf migrate`, whose record says it never touches `generated` or `verified` (see [How okf migrate moves a bundle to OKF v0.3](migrate.md)).
  - **Rejected:** a fix in `okf check --fix`, which never changes what `verified` says (see [What okf check --fix fixes, and how it writes](fixes.md)).
  - It reads every bundle the okf config lists, with no `--bundle`, since an actor's name is read across all of them.
  - A dry run by default, printing each file's change as a diff; `--write` applies it, and it commits nothing.
- **The old form is read by one parser, `readNamedActor`**[^named-actor]: `<scheme>:<id> (<name>)`, where `<scheme>:<id>` is an actor as `W103` reads one, a scheme of letters, digits, `+`, `.` and `-` starting with a letter and an id with no white space, that `isActor` also accepts; then exactly one space; then the name in parentheses, ending the value.
  - The name must be one a display name can be, and each `)` in it must close an earlier `(`, so `human:a (b) (c)` isn't read as the name `b) (c`.
  - Anything else, such as `human:a(b)`, two spaces, or `<producer>/<version> (<name>)`, isn't the form, and is never moved.
- **Each event in the form is moved by position:** `by` rewritten as the plain actor, double-quoted and composed (NFC), and the name added after the event's last pair, as a renewal adds one, then the record is checked to mean just that.
  - **Every `at` is kept**, so the move renews no sign-off.
    - **Rejected:** signing each record off again, which would date every sign-off today, claiming reviews that didn't happen.
  - An event whose `x-okf-display-name` already holds the name, composed, has only its `by` rewritten.
- **It moves an actor only when every name it's written with agrees**, across every record and `verifiedBy` and `signers`; it leaves for the signer, as a `Left:` line, and exits `1`:
  - an actor written with two names, whose events all stay as they are;
  - an event whose `x-okf-display-name` already says another name, or `null`, which leaves that actor's events too;
  - a record that already holds the plain actor at the same `at`, since the move would make one sign-off twice;
  - a record whose `verified` it can't edit by position, as a sign-off would refuse it, such as an alias or a `by` over two lines;
  - each `by` that's neither an actor `W103` accepts nor the form, such as `human:Ana Lima` or a list, to fix by hand, so a run that exits `0` leaves no `W103` on an event.
- **An actor moves in every record and the config, or nowhere**: a record left for one of the reasons above keeps its actors' names in every other record, `verifiedBy` and `signers` too, planned again until no record leaves an actor that still moves.
  - `okf verify` and `okf status` compare the signer's actor as written, so `verifiedBy` finds each of its sign-offs only while every record writes it the same way.
  - **Rejected:** moving the records it can and keeping `verifiedBy` in the old form, the first draft: every moved record then read as never signed off by the signer, and `okf verify` would sign it again in the old form.
- **It adds each actor's name to `displayNames` when the actor moves**, through the writer `okf config` uses (see [How okf config lists and edits the config](config-command.md)).
  - An entry that already gives the actor another name, or `null`, is reported and left; the actor's events still move, each keeping the name it was signed with.
  - A key written in the old form is reported for the signer to remove with `okf config displayNames remove`.
- **It writes `verifiedBy`, and each actor in `signers`, without its name**, in the same write, unless that actor's names stay in the records.
  - When `signers` changes, it says that a sign-off from GitHub reads `signers` from the default branch, so it uses the old actors until the change merges.
- **`--write` writes the config and the records in one `writeRecords` call**, the config first, restoring every file if one fails.
  - A record it can't read refuses the whole run, since it could hold a name.
- **A second run finds nothing to move**, says so, and exits `0`.
- **It says to run it when no open pull request changes a record, and no record is ticked on the dashboard**, as the owner chose:
  - a branch that edits a record and merges after the move sets that record back to draft, through the merge driver, which this command leaves as it is;
  - a tick on the dashboard signs a record only as it was ticked.
  - **Rejected:** teaching the merge driver about the move, which a one-time command doesn't warrant.

### How okf check and okf diff read the old form

- **Wherever they pair a sign-off across two copies of a record, they read the old form as its plain actor**, through `readPlainActor`[^named-actor], as the owner chose on 2026-12-18:
  - `T006`'s base match, `holdsEvent`, and the signer's latest current sign-off it judges by, read by plain actor[^trust-events];
  - `T007`'s `[by, at]` pairs, read composed, which every re-stamp and moved-record reader shares[^source-rules];
  - `okf diff` and `okf verify`'s sign-off diff, for the signer's own actor and each copy's events[^sign-off-diff][^sign-off-commit], and, as of 2026-12-25, the same diff `okf dashboard` reads for all its records together[^sign-off-diffs];
  - `okf verify`'s check for a sign-off on disk that `HEAD` lacks[^uncommitted-sign-offs].
- So the commit that moves the names re-stamps and signs off nothing: a record whose cited file changed still shows `T007`, a later edit under the moved sign-off still fails `T006`, and `okf diff` still diffs from the commit that made the sign-off.
  - **Rejected:** refusing a record with any other change against the base, the issue's first plan. A first run showed that reading the moved `by` as new cleared every pending `T007`, and that a body edit committed after the move passed `T006`; the refusal stopped neither.
  - **Rejected:** reading the old form everywhere an actor is compared, the writers included: a renewal would then renew an old-form event in place, keeping the old `by`.
  - **Rejected:** a wider parser for the pairing than for the move. One parser means the pairing reads exactly what the command moves.
- The rules that read one copy, such as `T002`, `T005` and `okf status`, and the writers, `okf verify`'s renewal and `--revoke`, still compare the actor as written.
- **`okf verify` doesn't ask for a display name while `verifiedBy` is in the old form**[^config], since the answer would sit beside the old actor and leave its events unmoved (see [How okf verify asks for a missing display name](display-name-question.md)).

## Why

- A one-time move clears `W103` from history a signer can't otherwise reach, since `--revoke` removes only the current event.
- Keeping each `at` and reading the old form as plain where sign-offs are paired keeps the move from claiming or hiding a review: the trust rules see the same sign-offs before and after.
- Leaving disagreements for the signer means no event takes a name its signer didn't write beside it.

## Consequences

- A repo with no old-form actors sees nothing change: `readPlainActor` returns a plain actor composed, as the pairing already compared it.
- An old-form actor in `generated.by` or `sources[].author` isn't moved, as [#504] leaves them out too.
- **As of [#521], a signer's actor typed in the old form is refused**, through the same parser, so the form doesn't come back once moved: `okf verify --by`, `okf init --by`, and `okf config verifiedBy set`, `signers add` and `displayNames set` (see [Which actors can sign a record](actor.md)).
  - One already in the config still signs until this command moves it, and `okf verify --revoke`, `okf status`, `okf diff` and `okf config displayNames remove` still take one, so a signer can revoke, list or remove what this command leaves.

## Links

- [#508], which asked for the move
- [#504], which added `x-okf-display-name` and `displayNames`
- [#506], whose writer adds each name to `displayNames`
- [#507], `okf verify`'s question for a missing display name
- [#521], which refuses a signer's actor typed in the old form
- [How okf check judges whether a sign-off still holds](trust-rules.md)
- [What a re-verification shows as changed](sign-off-diff.md)

[^migrate-names]: `src/migrate-names.ts`, the command's run, output and write.

[^migrate-names-plan]: `src/migrate-names-plan.ts`, `planMove`, the plan across every record and the config.

[^migrate-names-records]: `src/migrate-names-records.ts`, `scanRecord` and `planRecordMove`.

[^options-migrate-names]: `src/options/migrate-names.ts`, the command's flags and usage.

[^cli-migrate-names]: `src/cli/migrate-names.ts`, the command's runner.

[^named-actor]: `src/named-actor.ts`, `readNamedActor` and `readPlainActor`.

[^okf-spec]: OKF v0.3 §7, Actors: `<producer>/<version>` or `<scheme>:<id>`; §4.1, Extensions, which allows `x-okf-display-name`.

[^trust-events]: `src/trust-events.ts`, `holdsEvent` and `listHeldSignOffs`.

[^source-rules]: `src/source-rules.ts`, `readSignOffPairs`, behind `readStamp`.

[^sign-off-diff]: `src/sign-off-diff.ts`, `readSignOffDiff`.

[^sign-off-commit]: `src/sign-off-commit.ts`, `findSignOffCommit`.

[^sign-off-diffs]: `src/sign-off-diffs.ts`, `readSignOffDiffs`.

[^uncommitted-sign-offs]: `src/uncommitted-sign-offs.ts`, `findUncommittedSignOffs`.

[^config]: `src/config.ts`, `shouldAskDisplayName`.

[#504]: https://github.com/jjloneman/okf-tools/issues/504
[#506]: https://github.com/jjloneman/okf-tools/issues/506
[#507]: https://github.com/jjloneman/okf-tools/issues/507
[#508]: https://github.com/jjloneman/okf-tools/issues/508
[#521]: https://github.com/jjloneman/okf-tools/issues/521
