---
type: Decision
title: "How okf-tools ships the spec it follows"
description: "okf-tools keeps a verbatim copy of the pinned OKF spec in `spec/SPEC.md`, with its Apache-2.0 license, ships it in the package, and prints it with `okf spec`, so an agent reads the exact text, by section, before it reasons about an OKF field; an offline test ties the copy to the pin's blob SHA."
tags:
  - agents
  - distribution
  - okf-spec
  - pinning
  - spec
sources:
  - id: cli-spec
    resource: ../../src/cli/spec.ts
    title: src/cli/spec.ts, the okf spec runner
  - id: options-spec
    resource: ../../src/options/spec.ts
    title: src/options/spec.ts, okf spec's flags and usage
  - id: spec-copy
    resource: ../../spec/SPEC.md
    title: spec/SPEC.md, the verbatim copy of the pinned OKF spec
  - id: spec-module
    resource: ../../src/spec.ts
    title: src/spec.ts, the spec's copy and the reading of its sections
  - id: spec-note
    resource: ../../spec/README.md
    title: spec/README.md, where and at which commit the copy came from
  - id: spec-test
    resource: ../../src/spec.test.ts
    title: src/spec.test.ts, the offline checks of the copy against the pin
  - id: upstream-pin
    resource: ../../spec/upstream.json
    title: spec/upstream.json, the pin of the spec okf-tools follows
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-12T10:04:27Z" }
verified: { by: "human:jjloneman", at: "2026-12-15T05:59:02Z" }
---

# How okf-tools ships the spec it follows

On #257 an agent made a design choice about actors without reading the spec's section on them, since the text wasn't at hand. okf-tools already pins the exact spec text it follows (see [Which OKF spec okf-tools follows](spec-pin.md)), so it now keeps that text in the repo and in the package, where a person or an agent reads it with no network call.

## Decision

As of 2026-12-12, from `spec/upstream.json`[^upstream-pin], `spec/README.md`[^spec-note], `src/spec.ts`[^spec-module], `src/cli/spec.ts`[^cli-spec] and `src/options/spec.ts`[^options-spec], with `src/cli.ts`, `src/guide.ts`, `src/skills.ts`, `package.json` and the README:

- **`spec/SPEC.md` is a verbatim copy of `SPEC.md` at the pinned commit**, `527e81a`, the v0.3 text[^spec-copy], beside the pin.
  - The spec is under the Apache License 2.0, so its `LICENSE.md` is copied beside it, unchanged, and `spec/README.md` names the repo, the path and the full commit both came from.
  - That line is its own file, not a line added to the license, so both copies stay byte for byte what upstream holds. Upstream has no `NOTICE` file, so there's none to carry.
- **The pin gains `blob`, the git blob SHA of `SPEC.md` at `sha`**, and `src/spec.test.ts`[^spec-test] checks offline that the copy hashes to it, over its bytes, since the spec holds multibyte characters such as `§`.
  - The same test checks the copy's `**Version …**` line is the pinned `version` and `SUPPORTED_SPEC_VERSION`, and that `spec/README.md` names the pinned repo, path and commit, so a pin bump that forgets the copy fails.
  - `.prettierignore` leaves both copies alone, and `.gitattributes` marks them `-text`, so neither `pnpm check` nor a clone with `core.autocrlf` changes their bytes.
  - The spec watch doesn't read `blob`; the pull request that bumps the pin replaces both copies and `blob` with it, as AGENTS.md's Spec watch section says.
- **The copy ships in the package**: `files` in `package.json` lists `spec/SPEC.md`, `spec/LICENSE.md` and `spec/README.md`, and the test checks they're listed.
- **`okf spec` prints the copy**, as Markdown with no `[okf]` prefix and no line break added, so `okf spec > SPEC.md` writes the same bytes; it reads nothing else and writes nothing.
  - `--section <id>` prints one section and its subsections, up to the next heading of the same or a higher level, without the blank lines and the `---` break that end it.
  - An id is a number, such as `7` or `5.2`, or an appendix letter, such as `A`; `§7`, `7.` and `Appendix A` are read as the same, so a reference copied from the spec works as it is. Any other value is a usage error.
  - Headings inside fenced code, such as the examples' `# Schema` lines, are skipped, by the fence rules `okf check`, `okf mv` and `okf index` read records with, so a four-backtick block can hold a three-backtick one.
  - A section the spec doesn't have exits `1`, listing the top-level sections it does have, read from the copy, not written in the code.
  - `--path` prints the copy's absolute path, for a tool that reads files, and exits `1` when the file is missing.
- **`okf guide` and the skills `okf init` installs tell an agent to read the section** with `okf spec --section <id>` before it reasons about an OKF field or what it means, and to cite it; AGENTS.md says the same for this repo.
  - The pointer is in the guide's command list and the skills' shared line, not the agent block, so the README's quote of the block is unchanged.

## Why

- A pinned link still needs the network, and an agent that can't fetch it reasons from memory instead, as on #257; a copy in the installed package is always the text the installed version follows.
- Printing by section keeps what an agent reads short, and `§7`, as the spec writes it, is the reference an agent has in hand.
- **Rejected:** a copy of every spec version. okf-tools reads and writes only the pinned one; `okf migrate` already moves a v0.1 or v0.2 bundle to v0.3, so the differences that matter live in its code and tests.
- **Rejected:** checking `blob` against GitHub in the spec watch. The offline test already ties the copy to `blob` and to the pinned version, and a pin bump is reviewed against upstream.

## Consequences

- The package ships about 65 KB more: the spec and its license.
- A pin bump replaces two files and one field more, and `pnpm test` fails until it does.
- A consumer's installed skills change with the release, so `okf init --check` fails there until `okf init` runs again.

## Links

- [#365] — this decision: vendor the pinned spec, ship it, and add `okf spec`.
- [#257] — where a choice about actors was first made without reading the spec's section 7.
- [Which OKF spec okf-tools follows](spec-pin.md)
- [Which skills okf-tools ships, and how okf init installs them](skills.md)
- [What `okf guide` prints, and where the agent rules are written](guide.md)

[^cli-spec]: `src/cli/spec.ts`, the `okf spec` runner.

[^options-spec]: `src/options/spec.ts`, `okf spec`'s flags and usage.

[^spec-copy]: `spec/SPEC.md`, the verbatim copy of the pinned OKF spec.

[^spec-module]: `src/spec.ts`, the spec's copy and the reading of its sections.

[^spec-note]: `spec/README.md`, where and at which commit the copy came from.

[^spec-test]: `src/spec.test.ts`, the offline checks of the copy against the pin.

[^upstream-pin]: `spec/upstream.json`, the pin of the spec okf-tools follows.

[#257]: https://github.com/jjloneman/okf-tools/issues/257
[#365]: https://github.com/jjloneman/okf-tools/issues/365
