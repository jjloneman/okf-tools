---
type: Decision
title: "Which actors can sign a record"
description: "`okf.verifiedBy`, `--by` and each `okf.signers` actor must be an OKF actor, `<scheme>:<id>` or `<producer>/<version>`, with an id in any script, spaces and punctuation included, but no control character or bidirectional override, nor, typed for a signer, a name after it; it's written quoted and composed (NFC), and there is no default."
tags:
  - actors
  - config
  - exit-codes
  - frontmatter
  - okf-verify
  - validation
  - verification
  - yaml
sources:
  - id: actor
    resource: ../../src/actor.ts
    title: src/actor.ts, the actor rule and how two actors are compared
  - id: cli-verify
    resource: ../../src/cli/verify.ts
    title: src/cli/verify.ts, the verify command's runner
  - id: config
    resource: ../../src/config.ts
    title: src/config.ts, which reads the okf config, from okf.config.json or package.json
  - id: frontmatter-edit
    resource: ../../src/frontmatter/edit.ts
    title: src/frontmatter/edit.ts, verifyRecord's position-based edits
  - id: frontmatter-meaning
    resource: ../../src/frontmatter/meaning.ts
    title: src/frontmatter/meaning.ts, createEntry, which builds a new entry
  - id: frontmatter-touch
    resource: ../../src/frontmatter/touch.ts
    title: src/frontmatter/touch.ts, touchRecord's re-stamp of generated
  - id: named-actor
    resource: ../../src/named-actor.ts
    title: src/named-actor.ts, the old form and its refusal
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
  - id: yaml-spec
    resource: https://yaml.org/spec/1.2.2/
    title: YAML 1.2.2 specification
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-19T05:18:26Z" }
verified:
  - { by: "human:jjloneman", at: "2026-12-13T21:43:51Z" }
  - { by: "human:jjloneman", at: "2026-12-14T06:05:40Z" }
  - { by: "human:jjloneman", at: "2026-12-14T20:03:29Z" }
  - { by: "human:jjloneman", at: "2026-12-16T22:07:28Z" }
  - { by: "human:jjloneman", at: "2026-12-18T21:21:29Z" }
  - { by: "human:jjloneman", at: "2026-12-19T03:06:53Z" }
  - { by: "human:jjloneman", at: "2026-12-19T05:35:58Z" }
---

# Which actors can sign a record

As of 2026-12-13, okf-tools accepts any actor OKF v0.3 §7 allows, in any script, and writes it double-quoted, so YAML reads it back as written (issue [#388]). Until then it accepted only actors YAML could hold unquoted, so `human:Ada Lovelace` was refused.

## Decision

As of 2026-12-13, from `src/actor.ts`[^actor] and `src/config.ts`[^config]:

- **Who signs** comes from `--by <actor>`, else `okf.verifiedBy` in the okf config, `okf.config.json` or the `okf` key of `package.json` (see [Where okf-tools reads its settings](config-file.md)). With neither, the run stops with exit `1` and an error naming the setting as the repo's file spells it, such as `` `verifiedBy` in okf.config.json ``; there's no default actor.
- **Each actor `okf.signers` maps a GitHub login to** must be one too, or the config can't be read (see [How a record is signed off from GitHub](sign-off-from-github.md)).
- **`--by` on `okf touch`, `okf new` and `okf deprecate`**, which names who wrote `generated`, follows the same rule.
- **An actor is one of §7's two forms**[^okf-spec]:
  - `<producer>/<version>`, such as `claude-code/2.1.316`, with a producer holding no whitespace, `:` or `/`;
  - `<scheme>:<id>`, such as `human:jjloneman` or `process:nightly job`, with a scheme that starts with a letter and holds no whitespace, `:` or `/`.
- **The id, or the version, is an opaque string:** any script, such as `human:José García`, `human:Иван Петров` or `human:राम`, and any punctuation, spaces, quotes, `#` and commas included. It can't be empty.
- **It may hold no control character, C0 or C1, no line or paragraph separator (U+2028, U+2029), which YAML 1.1 readers read as a line break, no bidirectional override or isolate (U+202A to U+202E, U+2066 to U+2069), and no half of a surrogate pair.** The zero-width joiner and non-joiner are kept, since Hindi, Persian and other scripts need them.
- **Anything else is refused** before a record is touched, with an error that shows each refused character as an escape.
- **As of [#521], a signer's actor typed with a name after it, `<scheme>:<id> (<name>)`, is refused too**, though §7 allows it, since the name belongs in `okf.displayNames` (see [How a display name is shown beside a signer](display-names.md)), from `src/named-actor.ts`[^named-actor]:
  - where a person types one that will sign: `okf verify --by`[^cli-verify], `okf init --by`, and `okf config verifiedBy set`, `signers add` and `displayNames set`, whose `--actor`, or the `verifiedBy` it defaults to, would become a key;
  - with exit `1`, naming the plain actor, the `okf config displayNames set` command that saves the name, with `--` before a name that starts with `-`, or under `displayNames set` the `--actor` to pass for the name given, and `okf migrate-names` for names already in records;
  - read by the one parser `okf migrate-names` moves the form with, so only what that command moves is refused, and a near miss, such as two spaces before the name, is left for `W103` (see [How okf migrate-names moves a signer's name out of their actor](migrate-names.md));
  - an id that really ends in a space and parentheses, such as `process:nightly (eu)`, is refused with it, since the parser can't tell it from a name.
  - **Not refused:** a `verifiedBy` or `signers` actor already in the config, which still signs until `okf migrate-names` moves it, so a repo not yet moved keeps working; and `okf verify --revoke --by`, `okf status --by`, `okf diff --by` and `okf config displayNames remove`, which write no actor, so a signer can still revoke, list or remove what the move leaves.
  - **Rejected:** warning and signing anyway, since the record would then fail `okf check --strict` as `W103`; refusing only what's typed breaks no repo.
  - `--by` on `okf touch`, `okf new` and `okf deprecate`, which names who wrote `generated`, isn't refused, as `okf migrate-names` leaves `generated.by` too.
- **Every `by` and `at` okf-tools writes is quoted**, following the owner's decision in issue [#386]: a new `verified` entry, `{ by: "human:José García", at: "2026-12-12T19:57:42Z" }`[^frontmatter-meaning], and `generated` from `okf new`, `okf touch`, `okf mv`, `okf deprecate` and the merge driver[^frontmatter-touch]. Only `\` and `"` are escaped, and other characters are written as UTF-8.
  - Double quotes, unless the actor holds a `"` and nothing else needs an escape: then single quotes, `'human:Ada "A" L'`, since Prettier rewrites `"human:Ada \"A\" L"` that way, so a hook running both never flips it, as of [#401] (see [Which house rules okf check runs, and how a repo turns them on](house-rules.md)).
  - Renewing a signer's existing entry rewrites only its `at`, keeping that value's quotes[^frontmatter-edit], and its display name, as [How a display name is shown beside a signer](display-names.md) says.
- **Actors are written and compared composed (NFC):** `José` typed as one character or as `e` and a combining accent is the same actor, so a signer's own entry, an `okf.signers` entry and `okf check`'s comparisons all match whichever way it was typed.
- **`okf check`'s `W103` still warns about an actor with whitespace, or a scheme of anything but ASCII letters, digits, `+`, `.` and `-` after a first ASCII letter**, as upstream's `validate.py` does, since okf-tools keeps its checks in step with upstream's (issue [#388]).
  - So a record signed off as `human:Ada Lovelace` or `ñandú:abc` fails `okf check --strict`, which fails on a warning, and no setting turns `W103` off; a repo that checks with `--strict` signs with an actor without spaces whose scheme is ASCII, such as `human`.

## Why

- §7 says an actor's id "is an opaque string", so refusing a name for its script, or for a space or a comma, refused people the spec allows.
- Unquoted, YAML misreads such an actor: `human:Smith, Jr.` in a flow mapping is split into `by: human:Smith` and a key `Jr.` with no error, and `human:a #b` doesn't parse[^yaml-spec]. Inside double quotes, commas, `#` and indicators are text, so YAML 1.1 and 1.2 read such an actor back as written. A line or paragraph separator (U+2028, U+2029) and the noncharacters U+FFFE and U+FFFF are the exceptions: they're accepted and written as they are, a YAML 1.1 reader may read a separator as a line break, and both YAML specs leave the noncharacters out of what a document may hold, so a stricter reader may refuse the record.
- Quoting every actor, rather than only those that need it, gives one shape for every entry okf-tools writes, so a hand-written entry next to it shows the form to copy.
- The two forms of `José` look the same but are different bytes, so comparing them as written would let a signer's sign-off go unrecognized.
- Control characters would be written as escapes, and an override shows a name in another order than it's stored, so neither is a name a reader can check.
- A lookalike name can't sign off from GitHub as someone else, since `okf.signers` maps the GitHub login, not the name, to the actor.
- No default actor, because signing as the wrong person is worse than stopping: every run names who signs.

## Consequences

- `human:Ada Lovelace`, `human:O'Brien`, `process:ci` and `human:jj-loneman` work; `jjloneman`, `human:` and `12:30` don't.
- A record okf-tools edits gains quotes on the values it writes, while the values it doesn't change keep their form.
- A sign-off left uncommitted by an earlier okf-tools, written unquoted, no longer matches the one a re-run would write, so it's committed with a warning that the record has other changes (see [How okf-verify writes and commits records](writes.md)).

## Links

- [Issue #388][#388], which widened the rule and decided the composed form
- [Issue #386][#386], where the owner chose to write both values of an event double-quoted
- [Issue #401][#401], which writes single quotes where Prettier would rewrite double ones
- [Issue #521][#521], which refuses a signer's actor typed with a name after it

[^okf-spec]: OKF v0.3 §7's actor convention: `<producer>/<version>` for agents and tools, and `<scheme>:<id>` for other actors, such as `human:<id>` for people, `team:<id>` for groups, and `process:<id>` for automated processes; consumers must accept other schemes.

[^yaml-spec]: YAML 1.2.2 plain scalars, flow collections, and indicator characters.

[^actor]: `src/actor.ts`, the actor rule and how two actors are compared.

[^config]: `src/config.ts`, which reads the okf config, from `okf.config.json` or the `okf` key of `package.json`.

[^frontmatter-edit]: `src/frontmatter/edit.ts`, `verifyRecord`'s position-based edits.

[^frontmatter-meaning]: `src/frontmatter/meaning.ts`, `createEntry`, which builds a new entry.

[^frontmatter-touch]: `src/frontmatter/touch.ts`, `touchRecord`'s re-stamp of `generated`.

[^named-actor]: `src/named-actor.ts`, `checkSignerActor`, which `okf config` and `okf init` call too.

[^cli-verify]: `src/cli/verify.ts`, which checks `--by` before a sign-off, but not under `--revoke`.

[#386]: https://github.com/jjloneman/okf-tools/issues/386
[#388]: https://github.com/jjloneman/okf-tools/issues/388
[#401]: https://github.com/jjloneman/okf-tools/issues/401
[#521]: https://github.com/jjloneman/okf-tools/issues/521
