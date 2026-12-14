---
type: Decision
title: "How okf status reports a bundle's trust state"
description: "`okf status` lists every record under the first group that fits, changed, draft, never signed off, stale, or settled, judged against the signer's sign-off; it writes nothing, exits `0` whatever it finds, and prints a versioned JSON shape for programs."
tags:
  - agents
  - api
  - exit-codes
  - json
  - okf-status
  - staleness
  - status
  - trust-tiers
  - verification
sources:
  - id: cli-status
    resource: ../../src/cli/status.ts
    title: src/cli/status.ts, okf status's runner
  - id: frontmatter-read
    resource: ../../src/frontmatter/read.ts
    title: src/frontmatter/read.ts, the record state and trust tier reads
  - id: frontmatter-timestamps
    resource: ../../src/frontmatter/timestamps.ts
    title: src/frontmatter/timestamps.ts, the one timestamp reader
  - id: frontmatter-trust-times
    resource: ../../src/frontmatter/trust-times.ts
    title: src/frontmatter/trust-times.ts, the generated.at and sign-off times
  - id: frontmatter-types
    resource: ../../src/frontmatter/types.ts
    title: src/frontmatter/types.ts, the public types and constants
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: options-status
    resource: ../../src/options/status.ts
    title: src/options/status.ts, okf status's flags and usage
  - id: repo
    resource: ../../src/repo.ts
    title: src/repo.ts, loading records
  - id: repo-paths
    resource: ../../src/repo-paths.ts
    title: src/repo-paths.ts, resolving bundles and record paths
  - id: status
    resource: ../../src/status.ts
    title: src/status.ts, the okf status command
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-14T21:55:52Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T18:07:16Z" }
  - { by: "human:jjloneman", at: "2026-12-14T01:49:20Z" }
  - { by: "human:jjloneman", at: "2026-12-14T04:23:54Z" }
  - { by: "human:jjloneman", at: "2026-12-14T22:00:28Z" }
---

# How okf status reports a bundle's trust state

Repos tell agents to check a record's `verified` before changing the behavior it describes, which meant opening each file. `okf status` reports every record's trust state in one read-only command.

## Decision

As of 2026-11-25, from `src/status.ts`[^status], `src/options.ts` (since [#200], `src/options/status.ts`[^options-status]), `src/cli.ts` (since [#222], `src/cli/status.ts`[^cli-status]), `src/repo.ts`[^repo], `src/repo-paths.ts`[^repo-paths], `src/frontmatter/read.ts`[^frontmatter-read], and `src/frontmatter/types.ts`[^frontmatter-types]:

- **Each record is listed under one group, the first that fits**, in this order:
  - `changed`: signed off, then regenerated since, whatever its `status`; a sign-off ahead of the clock counts, as it does for `okf verify`;
  - `draft`: `status: draft`, with no sign-off it has changed since;
  - `unverified`, worded "Never signed off by `<signer>`": no entry from the signer, and not a draft;
  - `stale`: signed off and unchanged, but past its `stale_after`, or with one that can't be read;
  - `settled`: signed off, unchanged, and not stale.
  - `changed` comes first, since a sign-off that no longer holds is the one an agent could mistake for agreement; a draft regenerated after its sign-off is both, and lists there.
  - **Rejected:** listing a record under every group it fits, which repeats it, and a separate flag per fact in the text, which buries the one that matters.
- **The JSON keeps every fact beside the group**: `state`, `status`, `isStale`, `isStaleAfterMalformed`, and the times, so a program needn't rely on the order.
- **Each JSON record also carries `tier`, OKF v0.3's trust tier by its own names**, `unverified`, `machine-confirmed`, or `human-reviewed`, so a tool that reads v0.3's tiers, such as upstream's `okf-consume` skill, needn't translate okf-tools' states[^okf-spec].
  - It follows v0.3's rule: only `verified` events at or after `generated.at` count, from any actor, not only the signer; one from a `human:<id>` actor makes it `human-reviewed`, and others only, `team:` included, `machine-confirmed`.
  - As of 2026-12-13, every current event counts, history included, as §5.3 says, so an actor's older event that's still current counts beside their latest, and the tier can rise for a record whose latest event by one actor isn't current ([#386]).
  - Times compare to the millisecond, as `state` compares them, and §5.3 reads no clock, so an event dated ahead of it counts, which `okf check`'s `T004` warns about. An `at` that can't be read doesn't count, and a missing or unreadable `generated.at` lets every event count.
    - As of 2026-12-13, a time is read only in §5's two forms, a date-time with an offset or a date alone, by the one reader `okf check`'s `W101` uses too, so a time with no offset, a space before it, or no seconds can't be read ([#383]).[^frontmatter-timestamps] What an unreadable `generated.at` means for the tier is left to [#241], which waits on the spec.
      - Until then, a record whose `generated.at` can't be read has no generation time to compare, so its sign-off still counts and it never lists as changed, even after a regeneration in a lax form such as `2026-12-10 10:00:00`, which read as changed before; `okf check`'s `W101` flags the time, `okf verify` refuses the record, and `okf touch` stamps it again.
    - **Rejected:** a `schemaVersion` bump for the tier counting more events: `tier` keeps its type and values, and v0.3's rule is what it always claimed to follow.
  - As of 2026-12-13, a `generated` with no `by` has no `generated.at`, since OKF ignores a family entry missing its required key (§5.2, §11.2), as `okf check`'s trust rules judge it ([#379]).[^frontmatter-trust-times]
  - It sits beside `state` and the groups, which stay okf-tools' own, and the text output doesn't show it.
  - **Rejected:** renaming okf-tools' states to v0.3's tiers, since `state` answers a different question: whether the signer's sign-off still holds.
  - It landed before `okf status` was first released, so `schemaVersion` stays `1`: no program has read a shape without it.
- **Filters match those facts, not the group, and add up**: `--draft` is `status: draft`, `--changed` is changed since the sign-off, and `--stale` is past `stale_after` or unable to read it, so `--stale` finds a stale draft too; two filters list records matching either.
- **The signer is `okf.verifiedBy` or `--by`**, as for `okf verify`, and has no default; another actor's entry doesn't count.
  - **Rejected:** counting any actor's sign-off, which would call a record settled that the person never agreed to.
- **`stale_after` is stale from that instant on**, compared to the millisecond so never early, as the spec's `now >= stale_after` says[^okf-spec].
  - As of 2026-12-13, one that's there but can't be read as a time, text in no form §5 allows, or a list or mapping, is stale too, since a consumer never reads it as fresh (§5.5, §11.2); `isStaleAfterMalformed` says so in the JSON, and the record's line says so in the text, in whichever group it's listed ([#383]).
    - **Rejected:** a sixth group for it: a record takes the first group that fits, so a changed, draft or never-signed-off one would never reach it, and the line has to say why anyway.
    - **Rejected:** `isStale` alone, with no new field: it would change meaning with no version to show it, and a list `stale_after` would read `staleAfter: null` beside `isStale: true`, which a program can't explain.
- **It writes nothing, and exits `0` whatever it finds.** A usage error, a config it can't use, a named path that isn't a record in the bundles, or a bundle it can't list exits `1`.
  - **Rejected:** a non-zero exit when records need attention, which would make a report a gate; a check command is its own issue.
- **It reads records read-only**: a layout the edits refuse, or a `generated.at` ahead of the clock, which `okf verify` refuses, is still reported, since reading it is enough. A file it can't read as a record, from a near-miss block, invalid YAML, a symlink, or bytes it can't read, is listed under Skipped with why, and never filtered out.
- **`--format json` prints one document to stdout with no `[okf]` prefix**, through `output.data`, since a prefix would stop it parsing.
  - Its keys are always present, `null` for what the record doesn't have; `status` is as written, even one OKF doesn't define.
    - As of 2026-12-13, a null or empty value is one the record doesn't have (§11.2), so a `title` of only whitespace reports `null` ([#375]).
    - As of 2026-12-14, a file whose `type` is null, empty or only whitespace isn't a concept, so it isn't a record (§3.2): a full listing leaves it out, and one named is listed under Skipped with why, so a listed record's `type` is never `null`, which the shape keeps only so it doesn't change ([#381]).
  - **The shape is public API**: it carries `schemaVersion`, and a change to it bumps that number and ships as a breaking change. `StatusReport` types it in the library.
    - As of 2026-12-13 it's `2`, which added `isStaleAfterMalformed` and counts a `stale_after` that can't be read as stale ([#383]).
- **`status` runs only under `okf`**; the `okf-verify` alias stays `okf verify` alone.

## Why

- A read-only report is safe for an agent to run unasked, unlike `verify`, so it can be the first step before any change to a signed-off behavior.
- One group per record keeps the text short enough to read, and the JSON keeps the detail for anything that needs it.
- Exiting `0` keeps the command a report, and leaves judging to a check command built for it.

## Links

- [#43] — the read-only status report, with JSON output.
- [#115], which added `tier`
- [#200], which split `src/options.ts` by command
- [#222], which split `src/cli.ts` by command
- [#375] — a null `description` and `type` read as none.
- [#379] — a `generated` with no `by` ignored, as OKF v0.3 §11.2 says.
- [#381] — a file with no `type` read as no record, since only a concept is one (§3.2).
- [#383] — one strict reader for §5's timestamps, and a `stale_after` that can't be read counted as stale, with `schemaVersion` 2.
- [#386] — the tier counting every current event, history included, to the millisecond.
- [#241] — what an unparseable `generated.at` means for the tier, left open for the spec.
- [How okf-tools lays out its commands](command-layout.md)
- [Who verifies a record](who-verifies.md)
- [Which actors can sign a record](actor.md)

[^okf-spec]: OKF v0.3: §5, the two timestamp forms; §5.5, `stale_after`, an absolute instant, stale when `now >= stale_after`, and never fresh when it can't be parsed; §5.3, Trust tiers; §7, which gives only the `human:` scheme the human-reviewed tier; and §11.2's consumer rules.

[^status]: `src/status.ts`, the `okf status` command.

[^repo]: `src/repo.ts`, loading records.

[^repo-paths]: `src/repo-paths.ts`, resolving bundles and record paths.

[^frontmatter-read]: `src/frontmatter/read.ts`, the record state and trust tier reads.

[^frontmatter-timestamps]: `src/frontmatter/timestamps.ts`, `readTime`, the one timestamp reader.

[^frontmatter-trust-times]: `src/frontmatter/trust-times.ts`, `generated.at` and the sign-off times the state is judged by.

[^frontmatter-types]: `src/frontmatter/types.ts`, the public types and constants.

[^options-status]: `src/options/status.ts`, okf status's flags and usage.

[^cli-status]: `src/cli/status.ts`, okf status's runner.

[#43]: https://github.com/jjloneman/okf-tools/issues/43
[#115]: https://github.com/jjloneman/okf-tools/issues/115
[#200]: https://github.com/jjloneman/okf-tools/issues/200
[#222]: https://github.com/jjloneman/okf-tools/issues/222
[#241]: https://github.com/jjloneman/okf-tools/issues/241
[#375]: https://github.com/jjloneman/okf-tools/issues/375
[#379]: https://github.com/jjloneman/okf-tools/issues/379
[#381]: https://github.com/jjloneman/okf-tools/issues/381
[#383]: https://github.com/jjloneman/okf-tools/issues/383
[#386]: https://github.com/jjloneman/okf-tools/issues/386
