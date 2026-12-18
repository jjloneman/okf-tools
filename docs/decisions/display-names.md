---
type: Decision
title: "How a display name is shown beside a signer"
description: "`okf.displayNames` maps an actor to a name, or null; a sign-off writes it into its event as `x-okf-display-name`, a renewal brings it in line with the map, and okf status, the sign-off comment, the dashboard and the GitHub sign-off show it escaped after the actor, never instead of it."
tags:
  - actors
  - config
  - frontmatter
  - okf-sign-off
  - okf-status
  - okf-verify
  - output
  - package-json
  - validation
  - verification
sources:
  - id: display-name-edit
    resource: ../../src/frontmatter/display-name-edit.ts
    title: src/frontmatter/display-name-edit.ts, the renewal's edit of a display name
  - id: display-name-rule
    resource: ../../src/display-name-rule.ts
    title: src/display-name-rule.ts, the rule a name is held to
  - id: display-names
    resource: ../../src/display-names.ts
    title: src/display-names.ts, which reads, checks and shows okf.displayNames
  - id: draft-wording
    resource: ../../src/draft-wording.ts
    title: src/draft-wording.ts, which writes a signer in Markdown
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: sign-off-checks
    resource: ../../src/sign-off-checks.ts
    title: src/sign-off-checks.ts, the GitHub sign-off's checks on the signer
  - id: status
    resource: ../../src/status.ts
    title: src/status.ts, okf status's report
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-18T13:10:00Z" }
verified: { by: "human:jjloneman", at: "2026-12-18T21:21:53Z" }
---

# How a display name is shown beside a signer

As of 2026-12-18, a signer can be shown by a name as well as by their actor, so a reader who doesn't know `human:TrazomGnagflow1756` sees `human:TrazomGnagflow1756 (Wolfgang Amadeus Mozart)` (issue [#504]). The actor stays what every comparison reads; the name is only shown.

## Decision

As of 2026-12-18, from `src/display-names.ts`[^display-names] and `src/display-name-rule.ts`[^display-name-rule]:

- **`okf.displayNames` in the okf config maps an actor to a name, or to `null`** for an actor shown by username only, such as `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`.
  - Every key is an actor, as [Which actors can sign a record](actor.md) says, and two keys that compose (NFC) alike are refused.
  - A name can't be empty or blank, start or end with white space, or hold a character an actor can't, such as a line break or a bidirectional override; it's kept composed.
  - A bad map stops `okf verify`, `okf check` and `okf status`, as a bad `okf.signers` does.
  - **Rejected:** a name per GitHub login in `okf.signers`, which would leave a local sign-off with no name.
  - It lives where every other setting does, in `okf.config.json` or the `okf` key of `package.json`, as [Where okf-tools reads its settings](config-file.md) says ([#505]).
    - **Rejected:** a file of its own for the map, which would split the settings over two places.
- **A sign-off writes the name into its `verified` event** as `x-okf-display-name: "<name>"`, quoted, after `at`, the extension key OKF v0.3 §4.1 allows a producer to add[^okf-spec].
  - An actor the map leaves out, or maps to `null`, gets no key.
  - A new event picks one line or a block mapping by width, as issue [#503] lays out a long event, so a name often makes it a block.
- **Renewing the signer's event brings its name in line with the map**[^display-name-edit]: adds it after the event's last pair, with any `at` the event lacks; rewrites a different one quoted; takes one out with its pair when the map gives none; and leaves a quoted one equal to the map's, composed, as it is.
  - A pair that isn't the event's last is taken out from its key to the next key; the last, from the end of the value before it, so the event keeps its other pairs as written.
  - The edit refuses, for a hand edit, only when one is needed and the name is a block scalar or a collection, sits beside a comment the edit would take or move, or shares the event with a key that isn't plain text, which could name the display name too.
  - The record is listed as refused before the sign-off, as any other layout is, since the listing check is given the same name.
  - A renewal keeps the event's layout, so a one-line event the name takes past 80 columns stays one line.
    - **Rejected:** turning it into a block mapping, which rewrites more of the record than the renewal changes.
- **Which name is shown:** a past sign-off shows the name its own event holds, since that's what was signed and the map may have changed since; the signer about to sign shows the map's.
  - **Rejected:** always the map's current value, which would show a name the event never held.
- **Where it's shown, always after the actor, never instead:**
  - `okf status`: the "Never signed off by" heading, and `verifiedByDisplayName` in its JSON[^status];
  - `okf check --format json`: `signedOffByDisplayName` beside `signedOffBy`, in `draft` and in a `T007`'s `sourceChange`, present only when the event holds a name;
  - the sign-off comment and the dashboard, which read those facts, as `` `human:TrazomGnagflow1756` (`Wolfgang Amadeus Mozart`) ``, each part fenced as the comment fences any text a record supplies[^draft-wording];
  - the GitHub sign-off's summary, `verified as human:TrazomGnagflow1756 (Wolfgang Amadeus Mozart)`.
  - In a terminal, the name's hidden characters show as spaces, joiners kept, and a name past 200 code units is cut with an ellipsis, as a record's title is.
  - `okf check`'s rule messages, `okf diff` and `okf verify`'s diff headings, and `--revoke`'s refusals stay actor-only, since they identify an event or the actor whose state is read.
    - **Rejected:** the name in the diff headings too, which the issue doesn't ask for.
- **A sign-off from GitHub reads the map from the default branch**, as it reads `okf.signers`[^sign-off-checks], so a pull request that edits `okf.displayNames` signs with the old names until it merges.
  - A bad map there refuses the sign-off with the reason; it never stops the signer check, so `okf leave-draft` and the signer list still work.
  - The dashboard reads the default branch's whole config, so a bad map there fails its run with the reason, as a bad `okf.signers` does.
    - **Rejected:** refusing only the boxes of the signers it names, which would need the config read to skip one key the rest of okf checks.
- **The change is breaking:** `STATUS_SCHEMA_VERSION` goes to 4 and `CHECK_SCHEMA_VERSION` to 6, as any change to a JSON report's shape does.
  - **Rejected:** the name in text only, with no JSON field, which keeps the release a patch but can't reach the sign-off comment, built from `okf check`'s JSON.
- **`--revoke` and the merge driver need no change:** a revoke takes out whole events, and the merge driver keeps every field of an event.

## Why

- An actor such as `human:TrazomGnagflow1756` is stable but tells a reader little; a name beside it tells them who signed, while every comparison still reads the actor, so a name can never make one sign-off pass for another.
- Writing the name into the event keeps a record readable on its own, in any tool, without the repo's `package.json`.
- Showing an event's own name, not the map's, means a renamed signer's old sign-offs still say what was signed.
- Fencing and escaping the name, as a title is, keeps a name from injecting Markdown, a mention or a link into a comment, or reordering a terminal line.

## Consequences

- A repo that sets no `okf.displayNames` writes and shows exactly what it did before, apart from the two schema versions.
- A program that checks `schemaVersion` must accept 4 from `okf status` and 6 from `okf check`.
- Issues [#506], [#507], [#508] and [#509] build on this: setting names with `okf config`, asking for one in `okf verify`, moving old records, and `okf config` for the other settings.

## Links

- [Issue #504][#504], which added display names
- [Issue #503][#503], which lays out a long `verified` event, a named one included
- [Issue #505][#505], the standalone `okf.config.json`
- [Issue #506][#506], `okf config` with `list` and `displayNames`
- [Issue #507][#507], the one-time question in `okf verify`
- [Issue #508][#508], the command that moves old records
- [Issue #509][#509], `okf config` for the other settings

[^display-names]: `src/display-names.ts`, which reads, checks and shows `okf.displayNames`.

[^display-name-rule]: `src/display-name-rule.ts`, the rule a name is held to, and the key it's written under.

[^okf-spec]: OKF v0.3 §4.1, Extensions: a producer may add keys at any level, a `verified` entry included, and should name its own `x-<producer>-<name>`; a consumer must not reject an unknown key, and a producer that edits a file must keep the keys it doesn't know.

[^display-name-edit]: `src/frontmatter/display-name-edit.ts`, the renewal's edit of a display name.

[^status]: `src/status.ts`, `okf status`'s report and its JSON.

[^draft-wording]: `src/draft-wording.ts`, `formatOwnSigner`, which writes a signer in Markdown.

[^sign-off-checks]: `src/sign-off-checks.ts`, `checkSigner`, which reads the map from the default branch.

[#503]: https://github.com/jjloneman/okf-tools/issues/503
[#504]: https://github.com/jjloneman/okf-tools/issues/504
[#505]: https://github.com/jjloneman/okf-tools/issues/505
[#506]: https://github.com/jjloneman/okf-tools/issues/506
[#507]: https://github.com/jjloneman/okf-tools/issues/507
[#508]: https://github.com/jjloneman/okf-tools/issues/508
[#509]: https://github.com/jjloneman/okf-tools/issues/509
