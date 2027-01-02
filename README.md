# okf-tools

<!-- jj-kit-badges:start -->

[![CI status on main](https://img.shields.io/github/actions/workflow/status/jjloneman/okf-tools/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/jjloneman/okf-tools/actions/workflows/ci.yml?query=branch%3Amain)
[![Test coverage, enforced at 100%](https://img.shields.io/badge/coverage-100%25-brightgreen?logo=vitest&logoColor=white)](https://github.com/jjloneman/okf-tools/actions/workflows/ci.yml?query=branch%3Amain)
[![Design decisions in OKF](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fdocs%2Fdecisions%2Findex.md&search=okf_version%3A%20%22%28.%2A%29%22&replace=v%241&label=%F0%9F%93%9A%20decisions)](https://github.com/jjloneman/okf-tools/blob/main/docs/decisions/index.md)
[![npm downloads per month](https://img.shields.io/npm/dm/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![Source on GitHub](https://img.shields.io/badge/GitHub-jjloneman%2Fokf--tools-181717?logo=github&logoColor=white)](https://github.com/jjloneman/okf-tools)
[![Last published](https://img.shields.io/npm/last-update/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![License](https://img.shields.io/npm/l/@jjloneman/okf-tools?logo=opensourceinitiative&logoColor=white)](https://github.com/jjloneman/okf-tools/blob/main/LICENSE)
[![Node.js engine range](https://img.shields.io/node/v/@jjloneman/okf-tools?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![npm version](https://img.shields.io/npm/v/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![OKF version okf-tools follows](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fspec%2Fupstream.json&search=%22version%22%3A%20%22%28%5B%5E%22%5D%2A%29%22&replace=v%241&label=%F0%9F%93%9A%20OKF)](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md)
[![OpenSSF Scorecard](https://img.shields.io/ossf-scorecard/github.com/jjloneman/okf-tools?label=OpenSSF%20Scorecard)](https://scorecard.dev/viewer/?uri=github.com/jjloneman/okf-tools)
[![pnpm version okf-tools uses](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fpackage.json&search=%22packageManager%22%3A%20%22pnpm%40%28%5B0-9%5D%2B%5C.%5B0-9%5D%2B%5C.%5B0-9%5D%2B%29&replace=%241&label=pnpm&color=F69220&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Provenance signed](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fregistry.npmjs.org%2F%40jjloneman%2Fokf-tools%2Flatest&search=%22predicateType%22%3A%22https%3A%2F%2Fslsa%5C.dev%2Fprovenance%2Fv%5B0-9%5D%2B%22&replace=signed&label=provenance&color=brightgreen&logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![Types bundled](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fregistry.npmjs.org%2F%40jjloneman%2Fokf-tools%2Flatest&search=%22types%22%3A%22%5B%5E%22%5D%2B%5C.d%5C.%5Bcm%5D%3Fts%22&replace=bundled&label=types&logo=typescript&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![TypeScript version okf-tools uses](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fpackage.json&search=%22typescript%22%3A%20%22%28%5B0-9%5D%2B%5C.%5B0-9%5D%2B%5C.%5B0-9%5D%2B%29%22&replace=%241&label=TypeScript&color=3178C6&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Unpacked size](https://img.shields.io/npm/unpacked-size/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)

<!-- jj-kit-badges:end -->

<p align="center">
  <img src="assets/social-preview.png" alt="okf-tools: tools for Open Knowledge Format bundles" width="640">
</p>

Tools for [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) (OKF) bundles, run as `okf <command>`.

- **Sign-offs:**
  - `okf verify` signs records off.
    - `okf-verify` is its alias, and prints its lines under its own name.
  - `okf diff` shows what changed since a sign-off.
  - `okf status` reports where every record stands.
- **Setup:**
  - `okf init` writes a repo's config, keeps a block of agent instructions and the okf skills current, and turns the merge driver on.
    - `okf init --list` shows every part okf-tools offers, which ones a repo uses, and how to add the rest.
  - `okf config` lists the config, and edits any setting but `skip`, such as a bundle, a signer or a house rule's level.
  - `okf migrate` moves a v0.1 or v0.2 bundle to v0.3.
  - `okf migrate-names` moves each signer's name out of their actor, `human:<id> (<name>)`, into `x-okf-display-name`.
- **Indexes:**
  - `okf index` keeps each `index.md` in step with its records.
  - `okf tags` lists every tag with its record count.
- **Checks:**
  - `okf check` reports problems against the spec's rules.
  - `okf format` fixes the ones with one obvious fix.
- **Spec version:** it follows OKF v0.3 as of commit [`527e81a`](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) (2026-11-18) of the spec's home, `open-knowledge-format/open-knowledge-format`.
  - Every spec link in this repo points to that commit.
  - `okf --version` prints the installed version and the OKF version it follows.

## 📖 Table of contents

- [🎯 Why](#-why)
- [📦 Install](#-install)
  - [🎛️ Listing and editing the config](#️-listing-and-editing-the-config)
- [🚀 Usage](#-usage)
  - [🧰 Setting up](#-setting-up)
  - [🖐️ Interactive](#️-interactive)
  - [🤖 Non-interactive](#-non-interactive)
  - [🏳️ Flags](#️-flags)
  - [🔍 Diff](#-diff)
- [📋 Status](#-status)
  - [🧾 JSON](#-json)
- [🗂️ Index](#️-index)
  - [🔖 Tag index](#-tag-index)
- [✏️ New and touch](#️-new-and-touch)
- [🪦 Deprecate](#-deprecate)
- [🧳 Move](#-move)
- [🔀 Merge driver](#-merge-driver)
- [🚚 Migrate](#-migrate)
  - [🏷️ Moving signers' names](#️-moving-signers-names)
- [🩺 Check](#-check)
  - [🤖 In GitHub Actions](#-in-github-actions)
  - [✍️ Signing off from GitHub](#️-signing-off-from-github)
  - [📋 Listing what needs verifying](#-listing-what-needs-verifying)
  - [✅ Signing off from the dashboard](#-signing-off-from-the-dashboard)
  - [📏 Rules](#-rules)
  - [🔏 Trust rules](#-trust-rules)
  - [🏠 House rules](#-house-rules)
  - [⚙️ Config rules](#️-config-rules)
  - [🧹 Fixes](#-fixes)
- [🧭 Agents](#-agents)
  - [🧩 Skills](#-skills)
  - [🪝 Claude Code hook](#-claude-code-hook)
  - [📜 Spec](#-spec)
- [🏷️ Writing tags](#️-writing-tags)
  - [🎯 Choosing tags](#-choosing-tags)
  - [🔢 Listing tags](#-listing-tags)
- [📚 Library](#-library)
- [🛠️ Development](#️-development)
- [🔐 Security](#-security)
- [📄 License](#-license)

## 🎯 Why

- **An agent can draft OKF records, but whether a record is settled is the owner's call.**
  - [OKF v0.3 §5.4](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#54-lifecycle-status-and-superseded_by) reads a record with no `status` as `stable`, so a repo that keeps drafts apart writes `status: draft` on everything an agent produces.
  - The owner moves a record to `stable` once they've reviewed it.
- **`okf verify` makes that sign-off one step:**
  - **It sets `status: draft` to `stable`.** Any other status is left alone.
  - **It adds a `verified` event** with the current UTC time, and keeps the signer's earlier ones as history, as [OKF v0.3 §5.3](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#53-trust-tiers) says.
    - When nothing changed since the signer's latest event, its `at` at or after `generated.at`, that event's `at` is renewed instead, so a re-run adds no line.
    - A new event is written on one line, or as a block mapping when `okf.style` asks for one, both values quoted (see [Install](#-install)).
  - **It takes out `x-okf-restamp-reason`**, the reason a re-stamp gave, such as the merge driver's, with its whole line.
    - So an old reason never outlives the review it was written for.
    - It refuses one in a flow mapping, or with an anchor or tag before its key.
  - **It commits just those files**, never pushing and never skipping hooks.
    - It writes nothing when git would refuse that commit, such as mid-merge or for an ignored file.
  - **It reads frontmatter with a YAML parser but edits only the characters it changes**, never a YAML round-trip.
    - So nothing else in a record is reformatted.
  - **It refuses a record whose frontmatter isn't valid YAML**, rather than guess where its fields end.
    - It also refuses one whose block is almost right, such as one with no closing `---` or blanks around a fence, rather than take it for no frontmatter.
  - **It refuses a record that isn't valid UTF-8**, as the OKF spec requires, rather than rewrite the bytes it can't read.
  - **It refuses a record or bundle reached through a symlink**, since git commits the link, not the file it points to.
  - **It edits only the layouts below**, and refuses any other with a reason, for a hand edit.

- **The layouts it edits:**
  - **`status`, when it's `draft`:** one value on one line, quoted or not.
    - Any other status is left as written, in any form.
  - **`verified`:**
    - absent;
    - empty or null (`~`, `null`, `""`);
    - one `{ by, at }` event, inline or a block mapping, which becomes a `-` list when an event is added to it;
    - an inline list, on one line or wrapped over several, as Prettier wraps one past 80 columns;
    - or a `-` list, whose events may be inline, wrapped or block mappings.
  - **In a wrapped inline list**, it takes out the signer's event only where that event's lines hold no other.
  - **Every event's `by`, and the signer's own `at`:** one value on one line, quoted or not, empty (`at:`), or absent.
    - A bare key with no colon, `{ by: x, at }`, is refused.

- **It refuses:**
  - an anchor, alias, or tag on any of these;
  - a value spread over several lines;
  - a quoted or `?` key for `status` or `verified`;
  - and a `verified` holding a single value.
- **It also refuses, anywhere in the frontmatter:**
  - a carriage return that doesn't end a line;
  - an alias whose anchor isn't set before it;
  - an anchor set a second time;
  - and two keys that mean the same.
- **A record it would refuse is reported when the records are listed**, so it never stops the others from being written.
- **Every other field may take any form YAML allows**, and comments are fine anywhere.

## 📦 Install

See what okf-tools offers a repo, with nothing installed and nothing written:

```sh
npx --yes -p @jjloneman/okf-tools@latest okf init --list
```

Add it to the repo:

```sh
pnpm add -D @jjloneman/okf-tools
```

Then configure it in `package.json`:

```json
{
  "scripts": {
    "okf:verify": "okf verify"
  },
  "okf": {
    "bundles": ["docs/decisions", "docs/references"],
    "verifiedBy": "human:jjloneman"
  }
}
```

Or in `okf.config.json` at the repo root, the same settings at its top level, as JSON with comments:

```jsonc
{
  "$schema": "https://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@0.9/schema.json",
  // The bundles okf-tools reads.
  "bundles": ["docs/decisions", "docs/references"],
  "verifiedBy": "human:jjloneman",
}
```

- **The okf config is one of the two, never both.**
  - okf-tools reads `okf.config.json` when it's there, and otherwise the `okf` key of `package.json`.
  - With both, every command refuses, naming both files, since a setting edited in the one that lost would silently do nothing; an `okf` key counts even as `{}` or `null`.
  - A repo with no `package.json` keeps its config in `okf.config.json`; okf-tools still runs through a package manager, such as `npx`.
    - The merge driver and the Claude Code hook run `node_modules/.bin/okf`, so in a repo that doesn't install okf-tools the driver falls back to git's own merge, and the hook does nothing.
- **This README names each setting as `package.json` spells it**, such as `okf.bundles`; in `okf.config.json` it's `bundles`. A message names it as the repo's own file spells it.
- **`okf.config.json` allows `//` and `/* */` comments and trailing commas**, and a byte order mark.
  - It must be a regular file, not a symlink, of 1 megabyte or less, in UTF-8, so the GitHub sign-off reads it as a local run does.
  - Its `$schema`, which an editor reads for completion and checks, is no setting: every command but `okf init` ignores it.
- **`schema.json` ships in the package**, a JSON Schema of every setting; `okf init` names it in a new `okf.config.json`, by its release's major and minor version, so a patch release keeps the URL.
  - After an upgrade, `okf init` moves that URL to the release that's running, and until it does, `okf init --check` fails and `okf init --list` shows it as outdated, so the editor never checks against an older release's settings.
  - Any other `$schema` is yours and is left alone, such as a local path or an exact version, `@0.9.0`, and so is one for a later release than the one running. To hold the editor to one release's schema, name its exact version.
  - It refuses a key that isn't a setting, apart from `$schema`, so an editor flags a misspelled one as you type it.
- **A key that isn't a setting is ignored, and `okf check` warns about it** (`C001`), in either file, naming the closest setting when one is close, such as `okf.rules` for `okf.rulez`; `--strict` fails on it (see [Config rules](#️-config-rules)).
- **To have an editor check the settings, keep them in `okf.config.json`**: no editor checks the `okf` key of `package.json`, where only `okf check` catches a misspelled setting.
- **Before moving the config to `okf.config.json`, bump each workflow caller** to a release that reads it: an older `okf-check.yml`, `okf-sign-off.yml` or `okf-dashboard.yml` reads only `package.json`, and finds no config.

- **`okf.bundles`** lists the bundle directories, relative to the repo root.
  - Records are what [OKF calls concepts](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#32-concepts-assets-and-other-files): the `.md` files at any depth inside each whose frontmatter has a non-empty `type`, other than `index.md` and `log.md` at every level, which [OKF reserves](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#31-reserved-filenames), and anything under a name starting with `.`.
  - A listing skips any other `.md` file, and a command that edits or diffs one refuses it when named, while `okf status` lists it under Skipped; `okf check` warns about one with no `type` as `W120`.
  - A bundle inside another counts each record once.
  - A folder git ignores or that holds only ignored files, `.git`, a folder holding another clone, and a symlink to a folder are never read.
- **`okf.verifiedBy`** is the OKF actor each `verified` entry names.
- **`okf.displayNames`** (optional) maps an actor to the name shown beside it, such as `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`, or to `null` for an actor shown by username only.
  - A sign-off writes the name into its event, as `x-okf-display-name`, the extension key OKF v0.3 §4.1 allows, and renewing the event brings it in line with the map: added, changed, or taken out.
  - `okf status`, the sign-off comment, the dashboard and the GitHub sign-off show it after the actor, never instead of it: `human:TrazomGnagflow1756 (Wolfgang Amadeus Mozart)`.
  - A name can't be empty or blank, start or end with white space, or hold a control character, a line or paragraph separator or a bidirectional override; it's compared and written composed (NFC), and two keys that compose alike are refused.
  - A sign-off from GitHub reads the map from the default branch, as it reads `okf.signers`, and refuses with the reason when it can't be read; the dashboard's run fails then, as for a bad `okf.signers`.
- **`okf.exclude`** (optional) lists globs, relative to the repo root, of Markdown in a bundle that isn't a record, such as `["**/README.md", "docs/decisions/drafts"]`.
  - A glob that matches a folder excludes everything in it.
  - `*` matches dot files too.
  - A glob can't start with `!` (other than an extglob such as `!(drafts)`) or `/`, or end with `/`.
- **`okf.drafts`** (optional) is how `okf check` reports a record still `status: draft`:
  - `allow` says nothing;
  - `warn` makes it a warning;
  - `block` an error, for a branch that must not merge drafts;
  - unset, it's a notice.
- **`okf.rules`** (optional) turns on the house rules `okf check` runs, each `off`, `warn` or `error`, or `[level, { options }]` for one that takes options, as ESLint takes them (see [House rules](#-house-rules)).
  - Every one is off until named, or until a preset, `"recommended"` or `"recommended-tags"`, turns it on.
- **`okf.signers`** (optional) maps each GitHub login that may sign records off from GitHub to the actor its `verified` entries name, such as `{ "jjloneman": "human:jjloneman" }` (see [Signing off from GitHub](#️-signing-off-from-github)).
  - Unset, no one can.
- **`okf.skip`** (optional) lists the parts `okf init` leaves out, each one of `agent-block`, `merge-driver` or `skills` (see [Setting up](#-setting-up)).
  - `okf init --skip <part>` writes it.
- **`okf.style`** is how a new `verified` event, or a new `generated` entry, is laid out, and is optional:
  - `match`, the default, follows the record:
    - a block mapping when any `verified` event is one, or, with no event, when `generated` is;
    - otherwise one line, unless that line would pass 80 columns, then a block mapping;
  - `inline` always writes one line, however wide;
  - `block` always writes a block mapping, with `by:` and `at:` on lines of their own.
  - A first event goes bare, `verified: { by, at }`, when it's one line, and in a `-` list when it's a block mapping.

- **`okf init --bundle docs/decisions --by human:jjloneman` writes `okf.bundles` and `okf.verifiedBy` for you** (see [Setting up](#-setting-up)).
  - Both can be given on the command line instead (`--bundle`, `--by`); there is no default for either.
  - `okf.displayNames`, `okf.drafts`, `okf.exclude`, `okf.rules`, `okf.signers` and `okf.style` have no flag; `okf config` edits them, and every other setting but `okf.skip` (see [Listing and editing the config](#️-listing-and-editing-the-config)).
  - `okf.exclude` applies to `--bundle` too.

- **Every new event has its `by` and `at` quoted**, so YAML reads an actor in any script back as written, and the timestamp as text: in double quotes, or single ones for an actor holding a `"`, as Prettier leaves it:

```yaml
verified:
  - { by: "human:jjloneman", at: "2026-10-02T13:30:00Z" }
  - by: "human:José García (Departamento de Arquitectura)"
    at: "2026-10-09T08:15:00Z"
  - by: "human:TrazomGnagflow1756"
    at: "2026-10-11T09:40:00Z"
    x-okf-display-name: "Wolfgang Amadeus Mozart"
```

- **80 columns is measured as Prettier measures it**, at its default `printWidth`, counting a wide East Asian character or an emoji as two, so Prettier keeps every line `match` and `block` lay out as it is; a line `inline` writes, or an event in an inline list, may still pass it.
  - A repo's own `printWidth` isn't read.
- **A later event goes after the last one**, as a `-` item in a `-` list or an item in an inline list; a bare event becomes a `-` list first.
  - An inline list always takes an event on one line, on a line of its own when the list is wrapped.
- **An earlier event keeps its layout**, even past 80 columns, and a renewed one only its `at`, written quoted, and its `x-okf-display-name`.

- **Node 22 or later, and git, are required.**

### 🎛️ Listing and editing the config

```sh
okf config list
okf config displayNames set "Wolfgang Amadeus Mozart"
okf config displayNames set --none --actor human:TrazomGnagflow1756
okf config displayNames remove --actor human:TrazomGnagflow1756
okf config bundles add docs/references
okf config exclude add 'docs/decisions/drafts/**'
okf config signers add TrazomGnagflow1756 human:TrazomGnagflow1756
okf config style set block
okf config rules set tags-sorted warn
```

- **`okf config list` prints every setting, in order, and the file it came from**, `not set` for one that isn't, and writes nothing.
  - It prints a config `okf verify` would refuse as it is, so you can see what to fix, and a key okf-tools doesn't read is marked `(not an okf setting)`, which `okf check` warns about.
  - A character that could change how the terminal shows the line, such as a bidirectional override, is printed as a `\u` escape.
  - With no config, it says to run `okf init --bundle <dir>`, and exits `0`.
- **`okf config displayNames set <name>` gives an actor its display name**, and `set --none` records `null`, for an actor shown by username only; `remove` takes its entry out.
  - The actor is `okf.verifiedBy` unless `--actor` names another.
  - The name and the actor are checked as `okf verify` checks them, and written composed (NFC); an entry whose key composes to the same actor is replaced where it is.
  - `set` refuses an actor with a name written into it, such as `human:ana-lima (Ana Lima)`, as `verifiedBy set` and `signers add` do; `remove` takes one, to take out a key `okf migrate-names` left (see [Moving signers' names](#️-moving-signers-names)).
  - It refuses to edit a config `okf verify` would refuse, saying to fix it by hand first.
  - It writes the file that holds the config and commits nothing. In `okf.config.json` and in `package.json`'s `okf` key it rewrites only `displayNames`, keeping every other setting's text and every comment outside it; an `okf` key whose first setting doesn't start a line of its own, one level in, such as one on one line, is rewritten whole in the file's layout, as `okf init` does.
  - Setting a name an actor already has, or removing one it lacks, writes nothing and exits `0`.
- **The other settings take verbs by their shape**, and `skip` alone has none, since `okf init --skip` sets it:
  - `bundles add` and `remove` take a folder, from where you run it, and store it from the repo root, as `okf init --bundle` does. `add` needs the folder to exist; `remove` matches the path as written, so a folder already deleted can still go, but never the last bundle. Run `okf init` after, to update the okf lines in `.gitattributes`.
  - `exclude add` and `remove` take one glob, from the repo root wherever you run it, so quote it.
  - `signers add <login> <actor>` lets a GitHub login sign off from a pull request as the actor, and `signers remove <login>` takes it out. A login matches whatever its case, so `add` refuses one already mapped to another actor until it's removed. A sign-off on GitHub reads `signers` from the default branch, so an edit counts there once merged.
  - `drafts set`, `style set` and `verifiedBy set` set a single value; a `verifiedBy` actor is written composed (NFC). To unset `drafts`, delete it by hand.
  - `rules set <rule> off|warn|error` sets one house rule's level, keeping its options, and over a preset named alone writes `{ "extends": <preset>, <rule>: <level> }`. `issue-links`, `key-order` and `tags-vocabulary` need their options, so set those by hand first.
- **Each edit checks the result as `okf verify` reads it before writing**, and refuses what reading the setting would refuse, with the same message, leaving the file as it was.
  - An edit that changes nothing writes nothing and exits `0`.
  - With no config, an edit refuses, saying to run `okf init --bundle <dir>` first.
  - It rewrites the whole value it edits, in `okf.config.json` or in `package.json`'s `okf` key, in the file's own layout, so a comment inside that value is lost and a value on one line may spread over several; every other setting keeps its text, unless the `okf` key is rewritten whole, as above.

## 🚀 Usage

- **`okf --help` lists the commands**, and each command's `--help` prints its flags:
  - `okf verify --help`, the flags below;
  - `okf diff --help`, [its own](#-diff);
  - `okf status --help`, the ones in [Status](#-status);
  - `okf index --help`, the ones in [Index](#️-index);
  - `okf tags --help`, the ones in [Listing tags](#-listing-tags);
  - `okf new --help` and `okf touch --help`, the ones in [New and touch](#️-new-and-touch);
  - `okf deprecate --help`, the ones in [Deprecate](#-deprecate);
  - `okf mv --help`, the ones in [Move](#-move);
  - `okf merge-driver --help`, the ones in [Merge driver](#-merge-driver);
  - `okf migrate --help`, the ones in [Migrate](#-migrate);
  - `okf migrate-names --help`, the ones in [Moving signers' names](#️-moving-signers-names).
- **`okf --version` prints the installed version and the OKF version it follows**, such as `okf-tools 0.1.0 (OKF v0.3)`.
- **`okf guide` prints the guidance for agents** (see [Agents](#-agents)).
- **`okf spec` prints the OKF spec okf-tools follows**, or one section of it (see [Spec](#-spec)).
- **`okf` with no command, or one it doesn't know, prints the command list** and exits `1`.
- **Options follow the command:** `okf verify --yes --changed`, not `okf --yes verify --changed`.
- **`okf-verify <args>` runs as `okf verify <args>` does**, with the same exit codes.

### 🧰 Setting up

```sh
# Write the config, the agent block, the skills, and the merge driver's setup
pnpm exec okf init --bundle docs/decisions --by human:jjloneman

# Refresh them after an upgrade; the config is kept
pnpm exec okf init

# Leave parts out, and keep them out of every later run and --check
pnpm exec okf init --skip agent-block --skip skills

# Also check each record right after Claude Code edits it
pnpm exec okf init --claude-hook

# Run okf-check.yml on each pull request, pinned to this release
pnpm exec okf init --workflows

# Also sign drafts off from the pull request, once the app is set up
pnpm exec okf init --sign-off-environment okf-sign-off

# Keep one issue listing the records that need verifying
pnpm exec okf init --dashboard

# In every other clone: turn the merge driver on, writing no file
pnpm exec okf init --git-config-only

# In CI: fail when a file it writes is missing or out of date
pnpm exec okf init --check --no-git-config

# List every part, whether this repo uses it, and how to add it
pnpm exec okf init --list
```

- **It writes the okf config, where the repo keeps it**: `okf.config.json` when there is one, and otherwise the `okf` key of `package.json`.
  - With neither, it writes the `okf` key of `package.json`, or a new `okf.config.json`, starting with its `$schema`, in a repo with no `package.json`.
  - In an `okf.config.json` that's there, it moves a `$schema` it wrote for an earlier release to the release that's running; one you chose, or one for a later release, is kept (see [Install](#-install)).
  - `--bundle` replaces `okf.bundles`, relative to where you run it, and stored from the repo root.
  - `--by` sets `okf.verifiedBy`.
  - Every other key, and the rest of the file, comments included, is kept.
  - With both files defined, it refuses, as every command does; `okf init --git-config-only` says so, sets nothing and exits `0`, so an install never fails on it.
  - The bundles must already exist: it doesn't create folders or records.
    - For a bundle with no root `index.md`, which OKF v0.3 §8.1 asks for, it says how to add one; `okf init --check` doesn't fail for it, and `okf check` warns (`W125`).
  - With no `--bundle`, the configured bundles are kept, and it fails when there are none.
  - An actor is optional, since `okf verify --by` can name one instead.
- **With `--skip <part>`, it leaves a part out**, and saves the choice in `okf.skip`, so every later `okf init` and `okf init --check` leaves it out too.
  - The parts are:
    - `agent-block`, the block in `AGENTS.md`;
    - `merge-driver`, the `.gitattributes` lines and the clone's git config;
    - `skills`, the skills in `.claude/skills`.
  - Repeat it for more than one. It replaces the list, so a part you don't name comes back; to bring them all back, delete `okf.skip`.
  - Each run prints one line naming what it skips.
  - It deletes nothing: when a file still holds a part you skip, it says so, since that copy is no longer refreshed.
  - The Claude Code hook, the Copilot file and the workflow callers need no `--skip`, since each is written only when you ask for it. `--copilot` writes its file even when `agent-block` is skipped.
- **It writes the agent rules to `AGENTS.md`**, between `<!-- okf:start -->` and `<!-- okf:end -->` lines, creating the file when there's none (see [Agents](#-agents) for the text).
  - A file with no block gets it at the end.
  - A file with one gets it refreshed in place.
    - One that differs only in whitespace is current, so a formatter such as Prettier can rewrap it.
  - Nothing outside the markers changes.
  - `--copilot` writes it to `.github/copilot-instructions.md` too.
    - A file that already holds the block is always refreshed.
  - A marker missing its pair, repeated, or out of order is refused, and nothing is written.
- **It writes the okf skills to `.claude/skills/<name>/SKILL.md`** (see [Skills](#-skills)), whole, rewriting a skill an earlier `okf init` wrote, unless it differs only in whitespace.
  - A `SKILL.md` there that it didn't write is refused, and nothing is written.
- **It writes `.gitattributes` lines that hand each bundle's records to [the merge driver](#-merge-driver)**, `<bundle>/**/*.md merge=okf`, between `# okf:start` and `# okf:end` lines, as it writes the agent block.
  - Every Markdown file in the bundle is named, at any depth, its `index.md` included, which the driver merges as git would.
  - A line outside the markers that sets `merge` for the same pattern, or for `<bundle>/*.md`, to anything but `merge=okf` is refused, and nothing is written.
    - Someone chose that driver.
  - A bundle path is escaped and quoted as git reads it, so a wildcard, a quote, a space or a leading `!` in it matches itself.
- **With `--claude-hook`, it adds [`okf hook`](#-claude-code-hook) to `.claude/settings.json`**, so Claude Code shows the agent what `okf check` finds in a record right after it edits one.
  - It's off by default, since the settings file is shared by everyone who runs Claude Code in the repo.
  - Settings that already hold the hook are always refreshed, and every other setting and hook is kept.
- **With `--workflows`, it writes `.github/workflows/okf-check-caller.yml`**, which runs [the check workflow](#-in-github-actions) on each pull request.
  - It pins the workflow by the full commit SHA of the installed release's tag, with the tag in a comment, so the workflow and the okf that runs it are the same release.
  - Its `review-comments: true` keeps a comment on each pull request with drafts, listing them, and posts the `⏳ OKF drafts` status.
  - `--sign-off-environment <name>` also writes `.github/workflows/okf-sign-off-caller.yml`, which runs [the sign-off workflow](#️-signing-off-from-github) with the environment that holds the app's secrets.
    - Set up the app and the environment first; `okf init` can't.
    - It turns on the sign-off comment's checkbox, `/okf verify` comments and runs from the Actions tab, and the check caller's `sign-off-checkbox`.
  - A caller it wrote is refreshed by every `okf init`, with or without the flag.
    - It keeps the workflow's and the job's names, the check caller's triggers, and the job's `with:` inputs, and rewrites the rest, comments included.
    - An input the installed release doesn't declare is dropped, and named, since GitHub fails the whole run on one.
    - A file there that it didn't write is refused, and nothing is written.
  - Only a published release can write them, since the commit comes from the release's own build.
    - From a source checkout, `--workflows` and `--dashboard` are refused, and a plain `okf init` leaves the callers as they are.
  - Another workflow file that calls the same workflow is named, so you can remove its job, since both would run.
  - A bump of `@jjloneman/okf-tools` fails `okf init --check` until `okf init` runs in the same pull request, which moves the pins with it.
- **With `--dashboard`, it writes `.github/workflows/okf-dashboard-caller.yml`**, which keeps [an issue listing the records that need verifying](#-listing-what-needs-verifying), and writes no other caller.
  - It runs on each push to the default branch, the one `origin/HEAD` names when the file is first written, or `main` when git names none.
    - It prints the branch it chose; when that's wrong, change it in the file, and every later `okf init` keeps your change.
  - To verify records from the issue, set its `checkbox` and `environment` inputs, then run `okf init` again (see [Signing off from the dashboard](#-signing-off-from-the-dashboard)).
  - It's pinned, refreshed, refused and checked as the callers above are.
- **It sets `merge.okf.name` and `merge.okf.driver` in the clone's git config**, after the files, since git never reads them from the repo.
  - The driver runs `node_modules/.bin/okf`, or, when the `okf` running is a file in the repo outside `node_modules`, as in okf-tools' own clone, `node <that file>`.
  - It first runs that command with `--version`.
    - When that fails, such as before an install or with no `node` on `PATH`, it runs `git merge-file` instead.
    - So the record gets git's own markers rather than the current side with none.
  - The driver is set before the name, since git refuses to merge at all when a clone has the name and no driver.
  - git runs a merge driver from the top of the working tree, so the relative path works in a linked worktree too.
  - `--no-git-config` leaves the git config alone, as in CI or a read-only clone.
  - `--git-config-only` sets only it, writing no file, as in a `prepare` script.
    - When `okf.skip` lists `merge-driver`, it says so, sets nothing and exits `0`.
- **`--check` writes nothing.**
  - It exits `1` when:
    - `okf.config.json` names the JSON Schema of an earlier release than the one running, in a `$schema` that `okf init` wrote;
    - a block, a skill, the `.gitattributes` lines, or under `--claude-hook` the hook, are missing or out of date;
    - a block's markers are malformed;
    - a skill there isn't its own;
    - under `--workflows` or `--dashboard`, or once it wrote one, a caller is missing, isn't its own, is pinned to another release, passes an input the release doesn't declare, grants less than the release's jobs need, or differs from what a refresh would write;
    - the check caller offers the sign-off checkbox, but the sign-off caller doesn't answer it;
    - or the clone's git config is unset or differs.
  - `--no-git-config` skips the git config, as a CI clone never has it, and `--git-config-only` checks only it.
  - A part `okf.skip` lists isn't checked, so a repo can keep only the workflow callers, for example, and still fail when one is out of date.
- **`--list` writes nothing, and lists every part okf-tools offers**, with the next step for each one the repo lacks.
  - Each part is one of:
    - `in use`: there and current;
    - `outdated`: there, but old, broken or incomplete;
    - `missing`: not there, which may be the repo's choice;
    - `not applicable`: one the repo can't use, or lists in `okf.skip`.
  - It covers the installed version, the bundles and their OKF version, the `$schema` of `okf.config.json`, the house rules, every file `okf init` writes, the check in CI, the sign-off comment, the sign-off from GitHub and the dashboard issue.
  - **The `$schema` is judged as `--check` judges it**: `outdated` when it names an earlier release than the one running, until `okf init` moves it.
    - With no `okf.config.json`, no `$schema`, or one you chose, it's `not applicable`, since `okf init` leaves those alone.
    - An okf config that can't be read is `problem`'s to report: fix that first, since `okf init` moves nothing until then.
  - **A step is a command to run, or an edit to make** where no command makes it. It runs none of them.
  - **It works in a repo without okf-tools**, through the `npx` command in [Install](#-install): it finds folders whose `index.md` declares an `okf_version`, and names them in the steps.
  - **It covers the version that runs it.** After that `npx` command, update okf-tools first, since the other steps run the repo's own copy.
  - **A check in CI counts when a file in `.github/workflows`** calls `okf-check.yml`, runs `okf check`, or runs a `package.json` script that does. A script that runs another script isn't followed, so "no check found" doesn't mean the repo has none.
  - It exits `0` whatever it finds, even an okf config it can't read or one defined in both files, so use `--check` to fail a build.
  - It takes no other flag but `--format`.
  - **`--format json`** prints one JSON document to stdout, with no `[okf]` prefix:

    ```json
    {
      "parts": [
        {
          "name": "claude-hook",
          "title": "Claude Code hook",
          "detail": "no okf hook in .claude/settings.json",
          "next": ["pnpm exec okf init --claude-hook"],
          "state": "missing"
        }
      ],
      "problem": null,
      "repoVersion": "0.7.0",
      "schemaVersion": 1,
      "version": "0.7.0"
    }
    ```

    - `state` is `in-use`, `outdated`, `missing` or `not-applicable`.
    - `problem` says why the okf config can't be read, such as a `package.json` that isn't JSON or settings in both files, and is `null` when it can.
    - The shape is public API, typed as `PartsReport`: a change to it bumps `schemaVersion`, and ships as a breaking change. A new part isn't a change to the shape.
- **A plain `okf init` ends by saying how many optional parts are off**, when any are, and to run `okf init --list` to see them.
- **It never commits:** review what it wrote, then commit it.
- Exit codes: `0` worked or up to date, `1` failed or out of date.

### 🖐️ Interactive

```sh
pnpm okf:verify
```

- **Lists the records changed on the branch** (against the remote's default branch, or `main`) plus uncommitted ones, with a choice to widen to every record.
- **You pick records**, review what changed in each since your last sign-off (see [Diff](#-diff)), review the files and commit message, and confirm.
- **The first time you sign, it asks once for your display name**, when `okf.displayNames` has no key for your actor: the name shown beside it in the records you verify.
  - The field starts with a suggestion you confirm or edit: your GitHub profile name, when `gh` is signed in as your actor and answers within 2 seconds; else the `author` or `contributors` entry in `package.json` whose email is `git config user.email`; else `git config user.name`.
  - Leave it empty to be shown by username only, saved as `null`, so it never asks again either way.
  - The answer is saved to `okf.displayNames` and committed with the records, in the same commit.
  - When the config file has other uncommitted changes, the answer signs these records but isn't saved: it prints the `okf config displayNames set` command that saves it.
  - When the config can't be saved into, such as one git won't stage or a `package.json` that's a symlink, it doesn't ask, and says why.
  - When `okf.verifiedBy` still has a name written into it, such as `human:ana-lima (Ana Lima)`, it doesn't ask: run `okf migrate-names` first (see [Moving signers' names](#️-moving-signers-names)).
  - When a hook rejects the commit, the config keeps the answer on disk, uncommitted: commit it with the records, since a re-run doesn't ask again.
  - A sign-off from GitHub reads `okf.displayNames` from the default branch, so it shows the name once the branch merges.
- **It needs a terminal on both stdin and stdout**, and refuses to start without one.

### 🤖 Non-interactive

```sh
# The records you name, relative to where you run it
pnpm okf:verify --yes docs/decisions/package-promise.md

# Every changed record that still needs a sign-off
pnpm okf:verify --yes --changed
```

- **`--yes` alone is a usage error:** it needs `--changed` or record paths, so nothing is ever verified by accident.
- **A named record that's already verified, and unchanged since, is skipped**, unless that sign-off isn't committed yet, as after a hook rejected the commit.
  - Then the same command commits it as it is.
- **A signed-off record whose cited file changed in a commit since, as `T007` reports it, is signed off again**, with a line naming each change first, keeping its `generated` and `status`.
  - `--changed` includes each such record that cites a file the branch changed, though the branch didn't change the record; a draft the branch didn't touch stays out.
  - A cited file's uncommitted changes don't count, since no sign-off commit clears them: commit the file, then sign the record off again.
    - They don't hide a commit under them either: the record is signed off again for that commit.
    - Under `--changed`, they count as the branch changing the file, so a commit the base already has is included too.
  - The prompts offer the same records, with the same lines before each one's diff.
- **"Where you run it" is the folder you call `pnpm` from**, when that's in the package's repo.
  - With `pnpm --dir <package>` or `npm --prefix <package>` from another repo or no repo, paths resolve from the package root instead.
- **A record whose `generated.at` is ahead of the clock, as a wrong time zone writes it, fails the run** until its time is fixed.
- **So does a record whose `generated.at` isn't a time OKF v0.3 can read**, such as one with no offset, since no sign-off can be dated against it: `okf touch` stamps it again.
- **A sign-off whose `verified.at` is ahead of the clock counts as changed**, so the record is offered again.
  - Signing it renews that entry with the real time.
- **With `--stale-in <duration>`, each record signed off gets a `stale_after` that long after its sign-off**, replacing any it has.
  - `okf status` reports it as stale from then on.
  - Without it, a record's `stale_after` is left as it is.
  - The duration is ISO 8601, such as `P90D` or `P6M`, added in the calendar, so a month from January 31 is February 28.
  - `stale_after` is written in UTC to the second, after `verified`, as OKF v0.3's absolute instant.
- Exit codes: `0` worked, `1` failed, `2` nothing needed verifying.

To take your own sign-off back, such as one made by mistake, name the records with `--revoke`:

```sh
pnpm okf:verify --yes --revoke docs/decisions/package-promise.md
```

- **It takes out every current `verified` event of the signer's**, `okf.verifiedBy` or `--by`, and sets a `stable` record, or one with no `status`, back to `status: draft`, unless another event is still current.
  - An event of theirs older than `generated.at` stays, as the record's history.
  - Any other status stays as it is.
  - Another signer's event is never touched.
  - The whole `verified` field goes when every event in it came out.
- **A record with no current event of the signer's is reported and left alone**, and exit code `2` says there was nothing to revoke.
- **It edits under the same refusals as a sign-off**, and writes nothing when any record refuses.
- **It commits just those files, as a sign-off does**, or with `--no-commit` leaves committing to you.
  - After a rejected commit, the same command commits the revocation left on disk.
  - A sign-off that `HEAD` doesn't hold, since it was never committed, is taken out, but left out of the commit.
  - A record it doesn't commit whose staged copy still holds the sign-off, such as one you signed off with `--no-commit` and then ran `git add` on, is staged again.
    - So the next `git commit` can't take the sign-off.
    - When staging it would also stage other changes, it names the file instead, for you to `git add` or `git restore --staged`.
- **It needs `--yes` and record paths**, and doesn't take `--changed` or `--stale-in`.
  - The prompts never revoke.

To see what a `--yes` run would do first, add `--dry-run`:

```sh
pnpm okf:verify --yes --dry-run docs/decisions/package-promise.md
```

- **It prints each record's edit as a diff**, then what it would verify or revoke and commit, and writes and commits nothing.
- **It makes every check a real run makes before writing**, so it fails, or exits `2`, where the real run would.
- **It needs `--yes`**, since the prompts already show each record before you choose it.

### 🏳️ Flags

| Flag                    | Does                                                                          |
| ----------------------- | ----------------------------------------------------------------------------- |
| `--bundle <dir>`        | A bundle to scan, relative to where you run it; repeat for more.              |
| `--by <actor>`          | Who signs off, overriding `okf.verifiedBy`.                                   |
| `--yes`, `-y`           | Run with no prompts; needs `--changed` or record paths.                       |
| `--changed`             | With `--yes`: every changed record still needing a sign-off.                  |
| `--no-commit`           | Edit the files, but leave committing to you.                                  |
| `--stale-in <duration>` | Set each record's `stale_after` that long after its sign-off, such as `P90D`. |
| `--revoke`              | With `--yes` and record paths: take your own sign-off out of each record.     |
| `--dry-run`             | With `--yes`: print each edit as a diff, and write and commit nothing.        |
| `--help`, `-h`          | Print the usage.                                                              |

### 🔍 Diff

```sh
pnpm exec okf diff docs/decisions/package-promise.md
```

- **Prints what changed in each record you name since the signer last signed it off:** the diff from the commit that set their `verified.at`, in a record not generated again after it, to the file on disk, uncommitted changes included.
  - That commit may be the one that added the record, as when `okf verify` commits a new record or a branch with a signed record is squash-merged.
  - A merge, or a branch's commits interleaved with it by date, don't hide it, and neither does git's `log.follow` or `log.showSignature`.
- **A moved record is followed back to its sign-off at its old path**, as `okf check` follows it.
  - That's a move with `git mv` or `okf mv`, committed or not, with an edit in the same commit or a stub left by `okf mv --stub`.
  - The diff runs from that path, so an edit made before or with the move shows.
  - When several records could be the one it came from, such as two signed off together that moved in one commit, it prints the whole record.
  - A move in a merge isn't followed, and neither is a copy whose original was deleted in a later commit. The commit that brought the record there then counts as the sign-off, and the diff starts there.
- **When no commit shows what was signed, it says so and prints the whole record:**
  - a sign-off made by hand and not committed;
  - or one committed in a record generated again after it, such as a sign-off restored by hand after a regeneration.
  - A shallow clone that cuts off the sign-off's history counts too.
- **Control characters in a record print as escapes**, such as `\x1b`, so a record can't redraw the lines you're reviewing.
- **A record the signer never signed off is printed whole**, too.
- **It changes nothing.**
- **`--bundle` and `--by` work as they do for `okf verify`**, and `--by` picks whose sign-off to diff from.
- **Every line is prefixed `[okf]`**, like the rest of its output.
- **The interactive `okf verify` shows the same**, for each record you pick, before you confirm.
- Exit codes: `0` worked, `1` failed.

## 📋 Status

```sh
pnpm okf status
```

- **`okf status` lists every record's trust state in one read-only command**, so you, or an agent about to change the behavior a record describes, needn't open each file to check its `verified`.

- **Each record is listed under the first group that fits it**, in this order:
  - **Changed since sign-off:** signed off, then regenerated since (its `generated.at` is later), so the sign-off no longer holds, whatever its `status`;
    - a sign-off ahead of the clock, or one whose time can't be read, counts too;
  - **Draft:** `status: draft`, with no sign-off it has changed since;
  - **Never signed off:** no `verified` entry from the signer, and not a draft;
  - **Cited file changed since sign-off:** signed off and unchanged, but a file it cites in `sources` changed in a commit since, as `okf check`'s `T007` notes, so it needs signing off again with `okf verify`;
    - its line names the files, and so does a draft's when the same holds for it;
    - an uncommitted change doesn't count, as it doesn't for `okf verify`, but a commit under one does;
    - in a shallow clone, or when git can't read a file's history, it can't tell, and says why on stderr;
  - **Stale:** signed off and unchanged, but past its [`stale_after`](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#55-lifecycle-stale_after), the instant OKF says it goes stale;
    - a `stale_after` that can't be read as a time counts too, since OKF never reads one as fresh, and its line says so, in any group;
  - **Settled:** signed off, unchanged, and not stale.
- **A time is read only in OKF v0.3's two forms**: a date-time with seconds and an offset, such as `2026-10-02T13:30:00Z`, or a date alone, such as `2026-10-02`, the start of that day in UTC.
  - Any other, such as one with no offset or a space before the time, can't be read, as `okf check`'s `W101` warns.
  - A record whose `generated.at` can't be read has no generation time to compare, so any sign-off it has still counts, and it never lists as changed, even after a regeneration: `okf touch` stamps it again, after which it reads as changed until it's signed off.
- **The signer is `okf.verifiedBy`**, or `--by`, as for `okf verify`: another actor's sign-off doesn't count.
  - The one exception is a cited file's change: `T007` counts it as seen once anyone re-stamps or signs off the record after it, as `okf verify` does.
- **It writes nothing**, and exits `0` whatever it finds: it reports, it doesn't judge.
  - Only a usage error, a config it can't use, a named path that isn't a record, or a bundle it can't list exits `1`.
- **It reports a record `okf verify` would refuse to edit**, such as one in a layout the edits don't take, or one generated ahead of the clock, since reading it is enough.
- **A file it can't read as a record** is listed under Skipped, with why: one that can't be read, is reached through a symlink, has a near-miss frontmatter block, or isn't valid YAML or a mapping.
  - A file that isn't a concept, with no frontmatter or no `type` in it, isn't listed at all, unless you name it.

| Flag                | Does                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `<record>...`       | List only these records, relative to where you run it.                                     |
| `--bundle <dir>`    | A bundle to scan, relative to where you run it; repeat for more.                           |
| `--by <actor>`      | Whose sign-off counts, overriding `okf.verifiedBy`.                                        |
| `--changed`         | Only records changed since their sign-off.                                                 |
| `--draft`           | Only records with `status: draft`, changed or not.                                         |
| `--renew`           | Only unchanged records whose cited file changed since their sign-off, drafts included.     |
| `--stale`           | Only records past their `stale_after`, or whose `stale_after` can't be read, in any group. |
| `--format <format>` | `text`, the default, or `json`.                                                            |
| `--help`, `-h`      | Print the usage.                                                                           |

- **Filters add up:** `--changed --stale` lists the records that match either.
- **`--renew` lists what `okf verify` signs off again for a cited file's change**, while `--changed` means the record itself changed since its sign-off.
  - In a shallow clone it lists nothing, and says why on stderr.
- **`okf status --changed` is not `okf verify --changed`:** status means changed since the sign-off, and verify means changed on the branch.

### 🧾 JSON

- **`okf status --format json` prints one JSON document to stdout**, with no `[okf]` prefix, for a program or an agent to read:

```json
{
  "records": [
    {
      "changedSources": [],
      "generatedAt": "2026-10-05T09:00:00Z",
      "group": "changed",
      "isStale": false,
      "isStaleAfterMalformed": false,
      "path": "docs/decisions/package-promise.md",
      "staleAfter": null,
      "state": "changed",
      "status": "draft",
      "tier": "unverified",
      "title": "What every export promises",
      "type": "Decision",
      "verifiedAt": "2026-10-02T13:30:00Z"
    }
  ],
  "renewalFailures": [],
  "schemaVersion": 4,
  "skipped": [{ "path": "docs/decisions/broken.md", "reason": "…" }],
  "verifiedBy": "human:TrazomGnagflow1756",
  "verifiedByDisplayName": "Wolfgang Amadeus Mozart"
}
```

- **`verifiedByDisplayName`** is the name `okf.displayNames` gives `verifiedBy`, or `null`.
  - `schemaVersion` 4 added it.

- **`records`** holds the records listed, after any filters, in the order the bundles list them.
  - `path` is from the repo root.
- **`group`** is one of `changed`, `draft`, `unverified` (never signed off), `renew` (a cited file changed since the sign-off), `stale`, or `settled`.
- **`state`** is where the record stands with the signer's sign-off: `changed`, `unverified`, `verified`, or `renew`, as `getRecordState` judges it, except that a `verified.at` ahead of the clock counts as `changed`, as it does for `okf verify`, and a current sign-off that a cited file changed since is `renew`, whatever the group, so a draft can be `renew` too.
- **`changedSources`** lists the files a `renew` record cites that changed since, from the repo root, and is empty for any other.
- **`renewalFailures`** lists why some records couldn't be judged for `renew`, such as a shallow clone or a history git couldn't read, and is empty when every record git lists was; a record in a file git ignores is never judged.
  - `schemaVersion` 3 added both, and the `renew` state and group.
- **`isStale`** is whether the record is past its `staleAfter`, or its `stale_after` can't be read, whatever its group.
- **`isStaleAfterMalformed`** is whether its `stale_after` is there but can't be read as a time: text in no form OKF v0.3 allows, or a list or mapping, which leaves `staleAfter` `null`.
  - `schemaVersion` 2 added it.
- **`tier`** is the record's trust tier as OKF v0.3 names and calculates it, so a tool that reads v0.3's tiers needn't translate:
  - it counts every `verified` event, not only the signer's, history included, when it's at or after `generated.at`, compared to the millisecond;
  - `human-reviewed` when one of them is from a `human:` actor;
  - `machine-confirmed` when they're all from other actors, `team:` included;
  - `unverified` when there are none;
  - an event ahead of the clock counts, as v0.3 reads no clock, a missing or unreadable `generated.at` lets every event count, and otherwise one whose `at` can't be read doesn't.
- **`status`** is the `status` as written, even one OKF doesn't define.
  - `null` means none, which OKF reads as `stable`.
  - Every other field the record doesn't have is `null` too.
- **`skipped`** lists the files it couldn't read, and is never filtered, since their state can't be known.
- **The shape is public API.**
  - A change to it bumps `schemaVersion`, and ships as a breaking change.
  - A program should check it.
  - Its TypeScript type is exported as `StatusReport`.

## 🗂️ Index

```sh
# Rewrite each index.md's record lines from the records
pnpm okf index

# In CI: fail when an index is out of date
pnpm okf index --check
```

- **An `index.md` line repeats its record's title and description**, so the two drift apart.
- **`okf index` rewrites those lines from each record's frontmatter.**

- **A record line is a top-level list item that opens with a link to a record:** `- [Title](file.md) - description`.
  - The link text becomes the record's `title`, escaped, or its file name when it has none.
  - What follows becomes the `description`, on one line, after the separator the line already uses, such as `-` or `—`.
  - A line a formatter wrapped, such as Prettier with `proseWrap: "always"`, is read with the lines it wraps onto, each indented under it before any that ends a paragraph, such as a nested list, a heading, a block quote, an HTML comment, or fenced code, joined by single spaces.
    - A line that already reads as its record does is kept as written, wrapped or not, so `okf index --check` and `index-entry-stale` pass on a wrapped index.
    - A stale one is rewritten on one line, the lines it wrapped onto dropped, for the formatter to wrap again.
    - So a note of your own under a record line needs a blank line or a list marker before it; a bare indented line is read as the line's wrap.
  - The link's target, and anything else indented under the line, are kept, except a target in `<…>`, which is rewritten bare and percent-encoded, such as `my%20record.md` (§6), by `okf new` and `okf mv` too when they sync the index.
  - A target with a leading `/` is read from the bundle root (§6).
- **Each run of record lines is sorted by title, ignoring case**, so a grouped index keeps each record under the heading it's already in.
- **A record no line lists is added** to the first run, or under the first heading when the index has none.
  - The index that lists a record is the nearest `index.md` the bundle holds in its folder or a folder above it, inside the bundle.
    - One git would track that `okf.exclude` and a dot-folder don't leave out, the same index `okf check`'s index rules judge.
  - A file in a dot-folder isn't a record, and one `okf.exclude` leaves out has no index.
  - A record another list line already links to, nested or numbered, isn't added again.
  - A line spelling its path in another case names another file, since paths are case-sensitive on every OS (§6), so the record gets a line of its own.
  - A new line's target is relative to the index and percent-encoded where §6 says, such as `my%20record.md`.
- **A line linking to a gone Markdown file that the index would list is dropped**, by the same rule, since its record was removed.
  - One in the index's folder, or in a folder below it with no held `index.md` between, even from a committed index that no longer lists any record.
  - One with lines indented under it is kept, since those are yours.
- **Everything else is kept as written:** the frontmatter, such as a root index's `okf_version`, headings, prose, fenced code, and list lines that link to anything but a record.
- **It edits only the `index.md` files the bundles hold**, and never writes an index's own prose or headings.
- **An index listing a record it can't read is refused**, with why, since its line can't be written.
  - So is a symlinked index.
- **`--check` writes nothing**, and exits `1` when an index is out of date, for CI.

### 🔖 Tag index

- **Between two marker lines, `okf index` also keeps a list of every tag the index's records carry**, each with the records that carry it:

```md
<!-- tag-index:start -->

- `cli` — The command line: flags, selections, and output.
  - [How okf-tools lays out its commands](command-layout.md)
- `json` — Output for programs to read.
  - _No records yet._

<!-- tag-index:end -->
```

- **Tags are sorted, and each one's records by title.**
- **A tag's meaning is kept** from the line already there: write it after the tag and a dash, and later runs leave it.
  - A tag line a formatter wrapped is read with the lines it wraps onto, as a record line is, so the whole meaning is kept.
  - A tag line already written as `okf index` would write it, ``- `tag` — meaning``, is kept as written, wrapped or not, so `okf index --check` passes on a formatted index.
    - Any other is rewritten on one line, for the formatter to wrap again.
  - A bare line indented under a tag line with a meaning is read as part of it.
  - Anything else under it but its records is dropped, since the tag index is written afresh.
    - So keep notes outside the markers.
- **A tag no record carries any longer stays**, with a placeholder line, so the vocabulary never loses a tag unseen.
  - Delete its line to drop it.
- **Markers that aren't one start before one end refuse the index.**
  - Markers quoted in fenced code don't count.

| Flag             | Does                                                             |
| ---------------- | ---------------------------------------------------------------- |
| `--bundle <dir>` | A bundle to sync, relative to where you run it; repeat for more. |
| `--check`        | Write nothing; exit `1` when an index is out of date.            |
| `--help`, `-h`   | Print the usage.                                                 |

## ✏️ New and touch

```sh
# Start a draft record, listed in its index
pnpm okf new docs/decisions/caching.md --type Decision \
  --by claude-code/2.1.316 --title "How results are cached" \
  --description "One sentence on what was decided." --tag cache --tag cli

# Re-stamp records after editing them, setting stable ones back to draft
pnpm okf touch docs/decisions/caching.md --by claude-code/2.1.316 --draft
```

- **`generated.at` says when a record last changed.**
  - So a time typed by hand, or forgotten, makes a signed-off record look changed, or an edited one look signed off.
- **Both commands take it from the clock instead**, and neither has a flag for it.

- **`okf new` writes only the frontmatter**: `type`, then `title`, `description`, and `tags` when given, `status: draft`, and `generated: { by, at }`.
  - Under `okf.style: block`, `generated` is a block mapping, with `by:` and `at:` on lines of their own; under `match`, it's one line unless that would pass 80 columns.
  - You write the body.
  - Tags are written as a block list, sorted, each once.
  - The path must be a record's in a bundle, in a folder that exists, with nothing there yet, not even a symlink.
  - It then syncs the `index.md` that lists the record, as `okf index` does (see [Index](#️-index)).
  - With no index in its folder or above, it writes the record alone.
  - It writes nothing when that index can't be synced, and removes the record again if writing the index fails.
- **`okf touch` re-stamps `generated`**: `by` from `--by` and `at` from the clock.
  - When the record was signed off in that same second, `at` is written with milliseconds, such as `2026-12-15T21:31:33.412Z`, so that sign-off doesn't count for the new text.
  - It adds either, or `generated` itself after `status`, when it's missing, laid out as `okf.style` asks, as `okf new` lays it out.
  - With `--draft`, a `stable` record goes back to `status: draft`; any other status is kept.
    - A record with no `status`, or an empty one, gets `status: draft` too, since OKF reads it as `stable` (§5.4, §11.2).
    - It refuses a record it can't write that status in safely, such as one whose frontmatter is in braces, or whose `status` has an anchor: write `status: draft` by hand, then run it again.
  - It takes out any reason an earlier re-stamp wrote as `x-okf-restamp-reason`, such as the merge driver's, since a reason explains only the stamp it came with.
    - `okf verify` takes it out on sign-off.
  - **It's for a record whose text you changed.** When only a file a record cites changed, its text is as it was, so OKF v0.3 §5.2 gives it no new `generated.at`: leave it, and sign it off again with `okf verify` (see [Check](#-check)).
    - It takes no `--reason`, and says so when given one.
  - It edits in place, as `okf verify` does, keeping every other byte.
    - It refuses a record whose frontmatter it can't edit safely, such as a `generated` that isn't a mapping.
  - It writes nothing when any record refuses.
- **Neither adds or changes `verified`, and neither commits.**
- **With `--dry-run`, each prints what it would write as a diff, and writes nothing**, after the same checks, so it fails where a real run would.
  - `okf new` prints the record as a new file, and its index's edit.
- **`--by` must be an actor**: `<producer>/<version>` for a tool or an agent, such as `claude-code/2.1.316`, or `human:<id>` for a person, such as `human:jjloneman`.
  - It names who wrote the record, not who signs it off.
  - A record its own writer signs off gets a warning from `okf check` (`T005`), a person's included.
- Exit codes: `0` worked, `1` failed.

| Flag                   | Does                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `--by <producer>`      | Who wrote or edited the record, an actor. Required.                                   |
| `--type <type>`        | `okf new`: the record's `type`. Required.                                             |
| `--title <title>`      | `okf new`: its `title`.                                                               |
| `--description <text>` | `okf new`: its `description`.                                                         |
| `--tag <tag>`          | `okf new`: a tag; repeat for more.                                                    |
| `--draft`              | `okf touch`: set a `stable` record, or one with no `status`, back to `status: draft`. |
| `--dry-run`            | Print what it would write as a diff, and write nothing.                               |
| `--bundle <dir>`       | A bundle the records are in, relative to where you run it; repeatable.                |
| `--help`, `-h`         | Print the usage.                                                                      |

## 🪦 Deprecate

```sh
# Retire a record that another replaces, keeping it for links and history
pnpm okf deprecate docs/decisions/caching.md --by claude-code/2.1.316 \
  --superseded-by docs/decisions/cache-layers.md
```

- **OKF v0.3 retires a record by keeping the file with `status: deprecated`**, and names the record that replaces it, if any, in `superseded_by`.
  - So links and stored paths to the old one still lead somewhere.

- **It sets `status: deprecated`**, whatever the status was, adding `status` at the end of the frontmatter when there's none.
- **`--superseded-by <record>` sets `superseded_by`** to the record that replaces it, written from the bundle root with a leading `/`, which v0.3 reads the same from any folder in the bundle, and percent-encoded where §6 says, such as `/new%20dir/b.md`.
  - The replacement must be a record in the same bundle as every record it replaces, and not one of them.
  - Without it, any `superseded_by` is left as it is.
- **It re-stamps `generated`** as `okf touch` does, milliseconds included, since a deprecation changes what the record means to its readers:
  - a signed-off record shows as changed until it's signed off again;
  - signing it off keeps it deprecated.
- **It edits in place**, keeping every other byte.
  - It never adds or changes `verified`.
  - It never commits.
  - It writes nothing when any record refuses.
- With `--dry-run`, it prints each edit as a diff, and writes nothing.
- Exit codes: `0` worked, `1` failed.

| Flag                       | Does                                                                   |
| -------------------------- | ---------------------------------------------------------------------- |
| `--by <producer>`          | Who deprecated it, an actor, as for `okf touch`. Required.             |
| `--superseded-by <record>` | The record that replaces it, in the same bundle.                       |
| `--dry-run`                | Print each edit as a diff, and write nothing.                          |
| `--bundle <dir>`           | A bundle the records are in, relative to where you run it; repeatable. |
| `--help`, `-h`             | Print the usage.                                                       |

## 🧳 Move

```sh
# Rename a record, or move it to another folder of its bundle
pnpm okf mv docs/decisions/caching.md docs/decisions/cache/layers.md

# The same, leaving a short deprecated record at the old path
pnpm okf mv docs/decisions/caching.md docs/decisions/cache/layers.md --stub
```

- **Renaming a record by hand breaks every relative link to it**, its line in its `index.md`, and any `superseded_by` naming it.
- **`okf mv` moves it and fixes all of them in one step.**

- **It moves the record with `git mv`** when git tracks it, or a plain rename when it doesn't, within its own bundle.
  - `<to>` may be a folder, which keeps the record's file name.
  - The folder must already exist, as for `okf new`.
- **It rewrites every link to the record** in every Markdown file in the bundles: inline links, images, link reference definitions, and path fields such as `superseded_by` and `sources`.
  - A link from the bundle root, with a leading `/`, stays one; a relative one stays relative, keeping any `#fragment`.
  - A rewritten path is percent-encoded where §6 says, inside `<…>` too.
  - When the record changes folders, its own relative links and `sources` are rewritten to name the same files from its new folder, a link that climbs out of the repo included.
  - Links in code are left alone, and so are those in a `<pre>`, `<script>`, `<style>` or `<textarea>` block, or one that starts with `<?`, `<!X` or `<![CDATA[`.
- **It syncs the index line**: the index that listed the record drops its line and the one that now lists it adds one, as `okf index` would.
- **It lists the links to the record from outside the bundles**, such as in a README, by file and line, for you to fix.
- **With `--stub`, it leaves a short deprecated record at the old path**, as OKF v0.3 §5.4 suggests, so those links keep working.
  - Use it for a record something outside the repo may link to.
  - The stub's `superseded_by` names the new path, and follows the record when it moves again.
  - It has the record's `type`, its title with ` (moved)` after it, and no body, tags or sign-off.
    - The stub of an `Attested Computation` is a `Reference` instead, since OKF v0.3 §10.2 requires a `runtime` of that type.
  - Its index line goes in the index that lists the old path, in that index's first list.
  - It's staged when git tracks the record, so a commit of the move holds it.
  - It's refused when git ignores the old path, since a clone would never get the stub.
  - To move the record back, delete the stub first, since `okf mv` refuses a destination that exists.
  - A repo that turns on `tags-required` or `tags-count`, as `"recommended-tags"` does, fails the stub until you add its tags: one for `tags-required`, and at least `min`, by default 5, for `tags-count`.
  - A notice that a file the record cites changed before the move (`T007`) goes away once the move is committed, so verify the record before you move it.
- **It keeps every record's `generated` and `status`**, the moved record's included, so a signed-off record stays signed off.
  - A rewritten link is a link repair, which OKF v0.3 §5.2 says doesn't change `generated.at`, and `okf check` passes it (see [Trust rules](#-trust-rules)).
- **It refuses**, writing nothing:
  - a destination that exists, or that `okf new` wouldn't write, such as `index.md`, an excluded path, or a missing folder;
  - one outside the record's bundle, or that differs from it only in case;
  - a bundle declared before OKF v0.3, where a bare link may name a file from the bundle root: run `okf migrate` first;
  - a file whose rewrite it can't make safely, such as a path field in a block scalar or frontmatter with a YAML anchor.
- **It never adds or changes `verified`, and never commits.**
  - When a write fails, it writes the files back, removes any stub, and moves the record back.
- With `--dry-run`, it prints each edit as a diff, and writes nothing.
- Exit codes: `0` worked, `1` failed.

| Flag             | Does                                                                 |
| ---------------- | -------------------------------------------------------------------- |
| `--stub`         | Leave a deprecated record at the old path that names the new one.    |
| `--dry-run`      | Print each edit as a diff, and write nothing.                        |
| `--bundle <dir>` | A bundle the record is in, relative to where you run it; repeatable. |
| `--help`, `-h`   | Print the usage.                                                     |

## 🔀 Merge driver

```sh
# Once: name each bundle's records in .gitattributes, and set this clone's git config
pnpm exec okf init

# In every other clone: set only its git config
pnpm exec okf init --git-config-only
```

```gitattributes
# okf:start
# Written by `okf init` from @jjloneman/okf-tools, so git merges the records with `okf merge-driver`. Run it again to refresh these lines.
docs/decisions/**/*.md merge=okf
# okf:end
```

- **Every sign-off rewrites a record's `verified` and `status`, and every re-stamp its `generated`.**
  - So two branches that each signed off or re-stamped the same record conflict on those lines even when the body merged cleanly.
- **`okf merge-driver` is a [git merge driver](https://git-scm.com/docs/gitattributes#_defining_a_custom_merge_driver) that resolves that conflict** and leaves the rest to git.

- **It merges as git would first**, with `git merge-file` and the histogram diff git's own `ort` merge uses.
  - It keeps a clean merge as git made it, unless it differs from either side beyond the stamps and a trivial edit, under a sign-off that still reads as current.
    - A trivial edit is formatting, whitespace or link repair in the body, as `T006` judges it, with frontmatter that means the same, which OKF v0.3 §5.2 says doesn't change `generated.at`.
    - Then no one signed off the merged text, so it re-stamps it, as below, or stops the merge when it can't.
  - The repo's `merge.conflictStyle` shapes the markers, as it does for git.
- **On a conflict, it merges again with each side's stamps masked**: `verified`, `generated`, `x-okf-restamp-reason`, and a `draft` or `stable` `status`.
  - Each run of them on adjacent lines is masked as one line.
    - So a sign-off's `verified` on one side and a re-stamp's reason on the other, both added after `generated`, don't conflict either.
- **When only the stamps conflicted**, it keeps the current side's stamps.
  - It adds each stamp field only the other side has, unless one side took out a field the common ancestor had.
  - It merges the `verified` events one by one, so the record keeps both sides' sign-offs as history:
    - an event only one side added goes in where its time falls, laid out as `okf.style`'s `match` would, since a merge driver reads no config;
    - one the common ancestor had and one side renewed or revoked stays out;
    - an event is the same on both sides when it names the same actor and the same instant.
  - When both sides hold the merged text, up to a trivial edit, and the same `generated`, such as two branches that each signed off the same text, it stops there, and the record stays signed off.
    - `status` and `x-okf-restamp-reason` then come from the side that signed it off, so a record signed off on one side and still a draft on the other comes out `stable`.
    - A sign-off that isn't current never brings its side's `stable` over the current side's `draft`.
    - When the two sides between them revoked every sign-off that held the record, it comes out `status: draft` when either side is a `draft`, whichever side is current.
      - When neither side is a `draft`, it stays as the current side has it. Two signers who each ran `okf verify --revoke` on their own branch get that: each branch stays `stable` on the other's sign-off, so the merged record is `stable` with no sign-off.
  - Otherwise it re-stamps the record as `okf touch --draft` would, with a reason:
    - `generated.by` is `okf-tools/<version>`;
    - `generated.at` the clock;
    - a `stable` record, or one with no `status`, goes back to `status: draft`;
    - `x-okf-restamp-reason` says a merge combined two versions, which `okf check` quotes.
  - Neither side signed off the merged text, so it shows as changed until it's signed off again.
- **When one side moved the record with `okf mv --stub`, it stops the merge**, and its note names the new path.
  - The other side's sign-off or edit belongs to the record there, not to the stub.
  - Keep the stub, then make the other side's change at the new path.
- **Anything else gets git's own merge, markers and all**, and stops the merge:
  - a conflict in the body or any other field;
  - a file with no frontmatter or that isn't UTF-8 text;
  - a `verified` its events can't be merged around, in any version, the common ancestor's included, unless every version writes it the same:
    - one with an anchor, alias, tag or comment;
    - an event that isn't a mapping of text or null values, such as one with a number, or one written twice;
    - one event two versions write with different fields;
  - a record the re-stamp refuses.
  - A file both sides added merges the same way, with nothing for its ancestor.
- **Git doesn't pass a driver its `-X` options**, such as `-X theirs`.
  - So a conflict one of them would have settled stops at markers instead.
- **It never adds or changes a `verified` entry of its own, and never commits.**
  - Git commits a merge it resolved, as it would any clean merge.
  - Its notes go to stderr.
- **`.gitattributes` is committed, but `git config` isn't**, so each clone runs `okf init --git-config-only` once, or a `prepare` script runs it on install (see [Setting up](#-setting-up)).
  - Without it git ignores `merge=okf` and merges the records as text.
  - By hand, the two settings are `git config merge.okf.name "okf sign-off stamps"` and `git config merge.okf.driver "if node_modules/.bin/okf --version >/dev/null 2>&1; then node_modules/.bin/okf merge-driver --marker-size=%L --base-label=%S --ours-label=%X --theirs-label=%Y -- %O %A %B %P; else git merge-file --marker-size=%L -L %X -L %S -L %Y %A %O %B; fi"`.
- **`%S`, `%X` and `%Y` are newer placeholders than the others.**
  - On a git that doesn't fill them, drop those three flags, and the markers say `base`, `ours` and `theirs`.
  - Each flag takes its value after `=`, so a label that starts with `-`, such as a patch's subject in `git am -3`, still reads as one.
- **It needs a git whose `merge-file` takes `--diff-algorithm`**, as git 2.56 does.
- Exit codes: `0` merged cleanly, `1` left conflict markers, found a stub on one side, left a merge it couldn't re-stamp, or couldn't merge, which git reads as a conflict.

| Flag                     | Does                                                     |
| ------------------------ | -------------------------------------------------------- |
| `--marker-size <n>`      | How long each conflict marker is, git's `%L`; default 7. |
| `--base-label <label>`   | The common ancestor's label, git's `%S`.                 |
| `--ours-label <label>`   | The current side's label, git's `%X`.                    |
| `--theirs-label <label>` | The other side's label, git's `%Y`.                      |
| `--help`, `-h`           | Print the usage.                                         |

## 🚚 Migrate

```sh
# Print what moving each bundle to OKF v0.3 would change
pnpm okf migrate

# Apply it
pnpm okf migrate --write

# In CI: fail while a bundle still needs migrating
pnpm okf migrate --check
```

- **OKF v0.3 reads a path without a leading `/` from the folder of the file that holds it**, where v0.2's examples wrote path fields from the bundle root.
- **Bumping `okf_version` alone would quietly change what those paths name**, so `okf migrate` rewrites them in the same step.

- **It migrates a bundle that declares `okf_version` 0.1 or 0.2, or none**, which it reads as 0.2; an empty or null `okf_version` declares none.
  - One already on 0.3 is left alone, so a second run plans nothing.
- **In the bundle's root `index.md`, it sets `okf_version: "0.3"`.**
  - It fills in a missing `title` and `description` from the first heading and the paragraph right after it, saying what it filled in.
- **A bare path that names a file only from the bundle root is rewritten** to the relative path that names the same file from its own folder.
  - `references/calc.sql` in `metrics/revenue.md` becomes `../references/calc.sql`.
  - That covers:
    - the path fields `resource`, `sources[].resource`, `computation`, `executor.resource`, `attester.resource`, and `superseded_by`;
    - every Markdown link and link reference in a record's body, and in every other Markdown file in a subfolder that git doesn't ignore, such as a folder's `index.md` or `log.md`.
  - A `#fragment` or `?query` is kept on the rewritten path.
  - A path that is `.` or starts with `/`, `./`, or `../`, a URL, a bare fragment, a footnote, and anything in fenced or inline code are never touched.
  - A link that already names a file from its own folder is kept, even when the root holds a file of the same name, since v0.2 read links from their own folder too.
  - A record at the bundle root reads a bare path the same under both rules, so it never changes.
- **It never touches `generated` or `verified`**, since v0.3 re-stamps `generated.at` only for a change in meaning.
  - So a signed-off record stays signed off.
- **Every other character is kept as written**, quoting and line breaks included.
  - Each edit replaces only the path, by position.
- **It reports what needs a person**, as `Check:` lines, without changing it:
  - a bare path that names no file under either rule;
  - an index with no heading or paragraph to fill `title` or `description` from, or with one of them present but empty;
  - a v0.1 `timestamp` or `# Citations` list, which readers stop falling back to once the bundle declares 0.3 (§12.1).
- **It refuses a bundle, as `Blocked:` lines, and changes none of it** when:
  - a path field names one file from the bundle root and another from its own folder;
  - the bundle has no root `index.md` to declare the version in;
  - it declares a version newer than 0.3, or one that isn't `<major>.<minor>`;
  - a record, or a folder's `index.md` or `log.md`, can't be read or is a symlink;
  - its frontmatter uses YAML anchors or aliases where a value would change.
- **`--write` is all or nothing for each bundle**:
  - the root `index.md`, which declares v0.3, is written last;
  - a failed write restores the files already written.
- **It exits `1`** when a bundle is refused, or under `--check` when one still needs migrating; otherwise `0`.

| Flag             | Does                                                                |
| ---------------- | ------------------------------------------------------------------- |
| `--bundle <dir>` | A bundle to migrate, relative to where you run it; repeat for more. |
| `--write`        | Apply the changes; without it, print them as diffs.                 |
| `--check`        | Write nothing; exit `1` when a bundle still needs migrating.        |
| `--help`, `-h`   | Print the usage.                                                    |

### 🏷️ Moving signers' names

```sh
# Print what moving each signer's name out of their actor would change
pnpm okf migrate-names

# Apply it
pnpm okf migrate-names --write
```

- **A signer used to write their name into their actor**, as `by: "human:ana-lima (Ana Lima)"`, which `okf check --strict` fails as `W103`, in every event, history included.
- **It moves the name beside the actor**, where `okf verify` writes one from `okf.displayNames`:
  - `by: "human:ana-lima (Ana Lima)"` becomes `by: "human:ana-lima"` with `x-okf-display-name: "Ana Lima"`, in every record of every bundle the okf config lists;
  - `"human:ana-lima": "Ana Lima"` goes into `displayNames` in the okf config;
  - `verifiedBy`, and each actor in `signers`, lose their names too.
- **Every `at` is kept**, so no sign-off is renewed.
  - `okf check` and `okf diff` read `human:ana-lima (Ana Lima)` as `human:ana-lima` when they compare a record with an older copy, so the move signs off nothing: a record whose cited file changed still shows `T007`, and a later edit under the old sign-off still fails `T006`.
- **It leaves for the signer, as `Left:` lines, and exits `1`:**
  - an actor written with two names, whose events all stay as they are;
  - an event whose `x-okf-display-name` already says another name;
  - a record that holds the same sign-off in both forms, or whose `verified` it can't edit by position, such as an alias;
  - a `by` that isn't an actor in either form, such as `human:Ana Lima`, to fix by hand;
  - a `displayNames` entry that already gives the actor another name, or a key written with a name.
  - An actor moves in every record and the config, or nowhere: a record left keeps the actor's names in every other record, `verifiedBy` and `signers` too, so `okf verify` still finds each of its sign-offs.
- **Run it when no open pull request changes a record**, and no record is ticked on the dashboard: a branch that edits a record and merges after the move sets that record back to draft.
- **A sign-off from GitHub reads `signers` from the default branch**, so it uses the old actors until the move merges.
- **`--write` writes the config and the records in one go**, restoring them all if one fails, and commits nothing.
- **A second run finds nothing to move** and exits `0`.
- **A signer's actor typed with a name is refused**, so the old form doesn't come back: `okf verify --by`, `okf init --by`, and `okf config verifiedBy set`, `signers add` and `displayNames set` exit `1`, naming the plain actor and, outside `displayNames set`, the `okf config displayNames set` command that saves the name.
  - One already in the config still signs, until this command moves it.
  - `okf verify --revoke --by`, `okf status --by`, `okf diff --by` and `okf config displayNames remove` still take one, since they write no actor, so you can revoke, list or remove what this command left.
  - Only the exact form is refused; a near miss, such as two spaces before the name, isn't, and `okf check --strict` fails it as `W103` in a record.

| Flag           | Does                                                |
| -------------- | --------------------------------------------------- |
| `--write`      | Apply the changes; without it, print them as diffs. |
| `--help`, `-h` | Print the usage.                                    |

## 🩺 Check

```sh
# Report problems in the bundles against OKF's spec rules
pnpm okf check

# In CI: fail on warnings too
pnpm okf check --strict

# On a pull request: report only what the branch changed
pnpm okf check --changed

# Fix what has one obvious fix, then report the rest
pnpm okf format
```

- **`okf check` reads every Markdown file in the bundles that git would track**, records, `index.md` and `log.md` alike.
  - It reports what breaks the [spec](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md)'s rules, and whether each record's sign-off still holds.
  - It also warns about a key of the okf config that isn't a setting, on every run, `--changed` included (see [Config rules](#️-config-rules)).
- **It writes nothing unless `--fix`** (see [Fixes](#-fixes)).

```text
[okf] docs/decisions/log.md:5: error E005 log-date-heading: a log.md date heading must be YYYY-MM-DD (§9); found "May 1"
[okf] 12 files checked: 1 error, 0 warnings, 0 info.
```

- **Each finding names its file, line, severity, code, and rule.**
  - The codes and severities are those of upstream's own checker, `validate.py` in the spec repo's `okf-generate` skill, so both tools report a finding the same way.
- **An `error` breaks the bundle's conformance**, as §11.1 defines it, with two exceptions:
  - frontmatter that doesn't parse as a YAML mapping;
  - an `index.md` or `log.md` that breaks §8 or §9.
  - **The exceptions are `E002` too, though §11.1 counts neither:**
    - a file that opens with `---` but has no closing line that is exactly `---`, such as a closing `--- ` with a trailing space, which by §4 has no frontmatter, though such a fence almost always hides a record's frontmatter by a typo;
    - an anchor set a second time, which YAML 1.2 reads but upstream's checker refuses.
- **A `warning` is a value the spec calls invalid or advises against, but which doesn't break conformance**, such as a timestamp without an offset, which §5 says is no valid form, or an unknown `status` (§5.4).
  - The bundle still conforms.
- **`info` needs no fix**, such as a record past its `stale_after`, and never fails the run.
- **The trust rules judge each record's sign-off**, which no general OKF checker does (see [Trust rules](#-trust-rules)), and the house rules a repo turns on check conventions the spec leaves open (see [House rules](#-house-rules)).
  - A sign-off is current as OKF v0.3 counts one: at or after `generated.at`, to the millisecond. The trust rules also skip one ahead of the clock, which `T004` warns about.
- **A record whose body or frontmatter changed since the base branch under a sign-off from before the change that still counts is an error** (`T006`), as when `generated.at` wasn't re-stamped.
  - The message names what changed: the body, the frontmatter keys, or both.
  - **Every frontmatter key counts**, such as `title`, `description`, `sources` and a key of your own, such as `x-owner`, apart from:
    - `generated`, `verified` and `x-okf-restamp-reason`, which a re-stamp and a sign-off write;
    - `status`, when it goes between `draft`, `stable` and unset, so a change to or from `deprecated` counts;
    - `tags`, which help a reader find the record;
    - `stale_after`, which says when to look at the record again (§5.5).
  - **Values are compared, not text**, so these aren't changes:
    - quotes, layout, the order of the keys, and the order of `sources`;
    - a null, an empty string or an empty list where the key was missing, or the other way round;
    - a path written another way, or one that follows a file or record that moved, with the old path in a source's `title` rewritten too;
    - a `sources` entry added or repointed to follow a module split, as `T007` follows one;
    - a GitHub permalink in a `sources` entry's `resource`, pinned to another commit of the same file, with nothing else in the entry changed. It can't tell whether the file says the same there, so check that when you re-pin one.
  - A trivial edit to the body isn't a change, since OKF v0.3 §5.2 keeps `generated.at` for one: formatting, whitespace, or link repair.
    - The two bodies are compared after dropping, outside code, each inline link's or image's target, each link reference definition that starts a block, apart from its title, the brackets around link text, emphasis delimiters, escapes, bullet markers, blockquote markers, and the spaces around a table's pipes, and reading setext headings as `#` ones, every thematic break and table rule alike, and every run of whitespace as one space.
    - Fenced and indented code keep each line, blank ones included, and its indentation, apart from trailing whitespace, its container's indentation or `>`, and, for a fence, the fence's own indentation; inline code keeps every character but its whitespace. A `<pre>`, `<script>`, `<style>` or `<textarea>` block, or one that starts with `<?`, `<!X` or `<![CDATA[`, is kept as code is, the line that ends it whole.
    - Blocks are read as CommonMark reads them, so a line that only looks like a link reference definition inside a paragraph is text, which `okf mv` and `okf migrate` leave alone too.
    - So a re-wrap, `okf format`'s issue links, and `okf mv`'s and `okf migrate`'s link rewrites pass, while any other word, a heading's level, any other footnote edit, a link's title or an autolink's URL counts.
    - A footnote that only follows its source passes too, where `T007` and `T008` say the same code is now: the path git renamed the file to, or a module a split moved its declarations to.
      - Every claim that used the old label must move to the new one.
      - A definition may change only in the path it names, and one written for the new label must be the old label's with only that path changed.
    - It can't tell a link repaired from one pointed at another file, so both pass.
  - The base is where the branch left `origin/HEAD`, else `origin/main`, else `main`, as for `okf verify --changed`; with none, uncommitted changes are compared with `HEAD`.
  - In CI, fetch the base branch, such as with `actions/checkout`'s `fetch-depth: 0`: a shallow checkout has no base, so the gate sees no change.
  - A sign-off made on the branch, after the change, covers it.
- **A record whose `sources` cite a file in the repo is noted when the file changed in a commit outside the history of the record's re-stamps and sign-offs** (`T007`), and fails when it no longer exists (`T008`).
  - `T007` is a notice, so `--strict` doesn't fail on it: the record's text is as it was, so OKF v0.3 §5.2 gives it no new `generated.at`, and nothing but a new sign-off answers it.
  - `okf verify` signs such a record off again, naming each change, and the sign-off clears it once committed; `okf touch` doesn't, and isn't for it.
  - A `resource` counts when it resolves by §6's rules to a path in the repo, in the bundle or not, such as `../../src/check.ts` for code the record describes.
    - A URL and a scope descriptor are skipped.
  - A change is a commit to the file that isn't in the history of a commit that re-stamped or signed off the record, changing its `generated` or adding or renewing a `verified` entry, or uncommitted changes to it.
    - So a rebase that re-dates a branch's commits isn't noted, and a branch merged after the record's re-stamp is.
    - A commit that re-stamped the record too doesn't count, so a pull request that updates both passes.
  - An edit to the record that does neither, such as to `tags` alone, an `okf format`, or a sign-off taken out with `okf verify --revoke`, doesn't count as having seen the file, and neither does a merge that only took one side's re-stamp or kept both sides' sign-offs.
    - A commit that added the record counts, unless it moved it there.
    - A moved record is read across the move, so the move is neither a re-stamp nor a change, and a source change from before it is still noted. That holds for a move with `git mv` or `okf mv`, committed or not, with an edit in the same commit or a stub at the old path.
    - When one branch moves the record and another re-stamps or signs it off at its old path, that stamp counts once the two are merged, while the record still holds it.
    - A move counts as the commit that added the record when it's in a merge, when the record it came from can't be told, or when the record was never signed off and moved with a change and no stub.
  - While the record's own `generated` differs from `HEAD`'s, or its `verified` holds an entry `HEAD`'s doesn't, both readable, as an uncommitted re-stamp from `okf touch` leaves it, uncommitted changes to the file don't count, and a commit counts only when it's also later than both `generated.at` and the latest sign-off.
    - A record no commit re-stamped or signed off, such as one not committed yet, is judged by that time alone.
    - An uncommitted edit that does neither, such as an `okf format` fix, is judged as its commit will be.
  - A JavaScript or TypeScript file (`.ts`, `.mts`, `.cts`, `.js`, `.mjs` or `.cjs`) that those commits changed only in its layout and where its named imports come from doesn't count, so moving or renaming a module, splitting one into several, or reformatting it, isn't noted.
    - Layout is indentation, spaces, blank lines, trailing whitespace, and where a comment wraps.
      - A comment is compared by its words, so one wrapped onto more lines isn't noted, and one with a changed word is.
      - A comment a tool may read as a directive, such as `@ts-ignore`, `eslint-disable` or `prettier-ignore`, still counts when it's wrapped, and so does a comment after code that continues on the next line.
    - A line break added or removed between two tokens, and whitespace in a string, a template literal or a regex, still count, and so does merging `import type { A }` into `import { type A, b }` from the same module only when it changes which modules load or their order.
    - A name may move to a module that's the old one moved whole, or to one of a group of modules that hold the same declarations, split differently, such as a module split in two.
      - Every module of the group must be whole top-level declarations and nothing else, such as a statement or a side-effect import.
      - Each declaration must run no code as its module loads: a function, a type or an interface, or a `const`, `let`, enum or class with no call, `new`, `await` or tagged template outside a function's body, and one name to a `const` or `let`.
      - The file's imports must still run in the same order, read through each module of such declarations as the modules it loads, so a package no module loads any more still counts.
      - Each declaration must be the same tokens apart from layout, its doc comment included, and each name it uses must mean the same where it went; `export` may be added to one, but not taken off.
      - A module's header comment and the order of the declarations don't count.
      - When the whole history is judged at once, each commit since the record's newest re-stamp or sign-off is judged alone too, so a later edit to the moved code, which the record doesn't cite, doesn't undo the split.
    - A name added, removed, bound to another name, or changed between a type and a value still counts, and so do imports that run in another order, a name moved to code that isn't the same, an import moved into the code, a side-effect import, an `export … from` re-export, a dynamic `import()`, uncommitted changes, and a file that can't be parsed.
  - A workflow in `.github/workflows/`, or an `action.yml` or `action.yaml` in any folder, whose only change is an action's pin moved within its major version doesn't count either, so a weekly action bump isn't noted.
    - A commit SHA's version is read from the comment after it, which must be the version alone: `# v7.0.1`, or `# setup@1.2.0` with the same name before and after. A tag, such as `@v7`, is its own version.
    - In 0.x, a new minor still counts, as a new major does, and in 0.0.x, so does a new patch.
    - A pin whose version can't be read still counts, such as a branch, a prerelease, or a SHA with no comment or a longer one.
    - So do a SHA changed under the same full version, a SHA changed to a tag or back, a tag changed to one with more or fewer numbers, such as `@v7.0.1` to `@v7`, uncommitted changes, and any other change to the file, such as an action added, removed or swapped.
  - A file git renamed with no change, from a path the record cited at its newest re-stamp or sign-off, doesn't count either.
    - In a history with a merge, the newest is the one that has every other in its history, whatever their dates. When two never saw each other, or a merge dropped the newest, no rename, move or split is followed until the record's next re-stamp or sign-off.
    - `T008` on the old path names the new one.
    - `okf format` cites it there, in the entry's `resource` and wherever its `title` names the old path, keeping `generated` and `status`, so a signed-off record stays signed off.
  - A JavaScript or TypeScript module moved and committed with no change but its layout and where its imports come from, such as one moved a folder deeper with its relative imports rewritten to name the same files, is followed the same way, and `T008` says it was moved.
    - git pairs it with the old path by similarity.
    - It must be the old module with its named imports taken out, every import naming the same file, and no uncommitted changes to either path but a `git mv` of the new one.
  - A JavaScript or TypeScript module that a split moved declarations into or out of doesn't count either, once the record cites the modules its code went to.
    - Every declaration the module holds now must have been in a module the record cited at its newest re-stamp or sign-off, with the same tokens apart from layout and each name it uses meaning the same.
    - Each module is judged by its own declarations, so a later edit to one module of the split counts for that module, and for another only when it uses the declaration that changed. Code it already imported from another file isn't followed, so an edit there counts for that file alone.
    - A module the record cited then and still cites counts until the record cites every module its declarations went to.
    - Code that runs as its module loads may move too, since the record rests on what the code says.
    - For any other split module, `T007` names the modules its declarations went to that the record doesn't cite yet, and `T008` names them all. `okf format` doesn't cite them there, since which module a claim rests on is your call.
    - A module's header comment isn't compared, so check a claim that rests on one yourself.
    - A moved declaration the split also edited, a module that holds anything but declarations or has uncommitted changes, and a group of more than 32 modules still count.
  - A rename with any other change still counts, and so does a move git hasn't been told of with `git mv` or `git add`, whose new path is untracked.
    - So does a rename that uncommitted changes touch after a commit touched it, even where the content ends up the same, such as a rename committed and then only its new path's mode changed, since okf check reads the working tree once, against `HEAD`, rather than once for each re-stamp.
  - It works at file level, so it stays a notice: whether the prose still holds is the reviewer's call.
  - It reads the history git has, so in CI fetch it all, as for `T006`: in a shallow checkout the oldest commit seems to change every file, the record included, so it doesn't count.
- **`--changed` reports only on the files changed since the base branch**, from the branch diff and `git status`, and on the records whose `sources` cite a file the branch changed, for a pull request's check.
  - Without a base to diff against, it says so on stderr and reports on uncommitted changes alone.
- **It reads frontmatter as `okf verify` does**, so the two never disagree about a record.
- **A key the spec doesn't define passes without a finding**, so a repo can use okf-tools beside a tool that adds its own keys.
- **It skips what OKF leaves out of a bundle:** files and folders whose names start with `.`, and symlinks that lead out of the bundle; it skips what `okf.exclude` matches too.
- **It exits `1` on an error, or a file it can't read,** and under `--strict` on a warning too; otherwise `0`.
- **In GitHub Actions, text findings print as annotations too**, on the files they name, so they show on a pull request's diff.
  - Each still prints as a line, since GitHub shows only so many annotations.
- **`--format json` prints the report for a program**, with `schemaVersion`, `filesChecked`, `counts`, `findings`, and `skipped`.
  - A finding about the okf config, `C001`, comes first, and its `path` is the file that holds the config, not a Markdown file; `filesChecked` doesn't count that file.
  - A finding that names cited sources, as `T001` can, lists them in `sources`, each with its `path` from the repo root and its `resource` as written.
    - `schemaVersion` 2 added it.
  - A `T001` on a draft signed off before gives why in `draft`: `signedOffBy`, `signedOffAt` and `changedAt`, and, when it can tell, `changedBy`, `reason`, `change`, one of `text`, `sources` or `frontmatter`, and `changedKeys`, the frontmatter keys that changed, sorted.
    - `schemaVersion` 3 added it, and 5 added `changedKeys`.
    - When a cited file changed beside a key in `changedKeys`, or beside frontmatter that can't be compared, and the text didn't, `change` is `frontmatter` and the finding's `sources` lists that file.
    - `changedKeys` is empty when no key that `T006` counts changed, and left out when the frontmatter can't be compared key by key.
  - `draft` and the `sourceChange` of a `T007` give `signedOffByDisplayName` too, the name that sign-off's event holds, when it holds one.
    - `schemaVersion` 6 added it.
  - Its shape is public API.
    - A change to it bumps `schemaVersion`.
    - Its TypeScript type is exported as `CheckReport`.

| Flag                   | Does                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `--bundle <dir>`       | A bundle to check, relative to where you run it; repeat for more.                                                                   |
| `--changed`            | Report only on what changed since the base branch.                                                                                  |
| `--dry-run`            | With `--fix`: print each fix as a diff, write nothing, and report as if the fixes were made.                                        |
| `--fix`                | Fix what has one obvious fix first, then report the rest.                                                                           |
| `--format <format>`    | `text`, the default, or `json`.                                                                                                     |
| `--review-file <file>` | Write each draft's `T001`, and each `T007` for a committed change, to `<file>` as JSON for `okf review-comments`; text format only. |
| `--strict`             | Exit `1` on a warning too.                                                                                                          |
| `--help`, `-h`         | Print the usage.                                                                                                                    |

### 🤖 In GitHub Actions

This repo publishes a reusable workflow that runs `okf check` on another repo's bundles, so each repo needn't copy the same job. `okf init --workflows` writes its caller, `.github/workflows/okf-check-caller.yml`, and refreshes it on each `okf init` (see [Setting up](#-setting-up)):

```yaml
# Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh it.
# It keeps the workflow's and the job's names, the triggers and the job's
# `with:` inputs, and rewrites the rest, comments included.
name: 📚 OKF records
on:
  pull_request: {}

# A newer push to a pull request supersedes its earlier run; a push to a
# branch is never cancelled.
concurrency:
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
  group: ${{ github.workflow }}-${{ github.ref }}-${{ github.event_name == 'pull_request' && 'pr' || github.sha }}

# Nothing by default; the job grants what the called workflow's jobs ask
# for, or GitHub fails the whole run before it starts.
permissions: {}

jobs:
  okf:
    name: 📚 OKF records
    permissions:
      contents: read
      pull-requests: write
      statuses: write
    uses: jjloneman/okf-tools/.github/workflows/okf-check.yml@<commit SHA> # v<version>
    with:
      review-comments: true
```

- **It's pinned by a full commit SHA**, with the release tag in a comment, the commit the installed `@jjloneman/okf-tools` was released from, so move the pin by upgrading the package and running `okf init`; a pin moved alone fails `okf init --check`, and the next `okf init` moves it back.
- **It checks out the full history**, and diffs against the branch a pull request targets, or the default branch on a push, so the `--changed` gate sees every change the branch made.
  - On a push to the default branch itself, `--changed` has nothing to compare, so it checks no files; set `changed: false` to check them all.
- **By default it runs the `okf` the repo's own pnpm lockfile installs**, so the version that checks CI is the one that signs records off locally.
  - It reads the pnpm version from `packageManager` in `package.json`, which that path needs.
  - Set `okf-version` to run a version from npm instead, for a repo without pnpm or without okf-tools in its dependencies.
    - That install takes no package published in the last 7 days, except okf-tools itself, and doesn't read the repo's `.npmrc`.
    - It needs Node 22.9 or later.
- **Declare `contents: read`, `pull-requests: write` and `statuses: write` on the calling job**, as the example does, even without `review-comments`.
  - GitHub fails the whole run before it starts when a called job asks for more than its caller grants, even a job that would be skipped.
  - The check job reads only. The comment's job, `💬 OKF sign-off comment`, asks for all three, and runs only with `review-comments`, on a same-repo pull request, so anywhere else no job gets the writes.
- **Its status check is named `<calling job's name> / 🩺 OKF check`**, such as `📚 OKF records / 🩺 OKF check`; a required check names it that way.
- **Findings print as annotations** on the pull request's diff, as `okf check` does in any GitHub Actions run.
  - GitHub shows annotations only on the Files changed tab and the check's page, never on the conversation.
- **`review-comments: true` also keeps one comment on the pull request's conversation** that lists its draft records and how to verify them, and posts the `⏳ OKF drafts` commit status on its head.
  - Drafts still print as annotations.
  - A pull request from a fork, or any other event, gets the annotations alone, with no comment and no `⏳ OKF drafts` status.
  - The check job runs `okf check --review-file`, and the comment's job `okf review-comments`, from the same okf: the repo's own, or `okf-version`.
  - Review threads an older OKF check posted stay as they are; resolve them by hand.
- **Its heading counts the drafts to verify**, such as `📝 1 draft to verify`, and the line under it says who needs to verify them, or leave them as drafts, before the pull request can merge, and that the `⏳ OKF drafts` check fails until then.
  - The signers are read from `okf.signers` on the default branch, each as code, as `` `a`, `b` or `c` ``; one of them is enough.
  - Under `okf.drafts: block`, it says the drafts can't merge as drafts.
  - With no one in `okf.signers`, it says to verify them in a terminal.
- **The sign-off comment lists each draft record by its title**, linked to its file in the diff, then its path, and says where it stands:
  - A record with no title, or one the pull request doesn't change, is listed by its path alone.
  - not verified: new in this pull request, when the pull request adds the file;
  - not verified: edited in this pull request;
  - not verified: changed since someone verified it, naming who and the day;
    - a draft also names the files it cites that changed since it was written, as `T007` reports them;
  - verify again: someone verified it, naming who and the day, then a file it cites changed, naming at most three, for a record still signed off, as `T007` reports it, the pull request's own records and those it doesn't change alike;
    - it doesn't count toward the heading or the `⏳ OKF drafts` status, so it never blocks the merge;
    - once it's verified again, or `T007` no longer reports it, the row says it no longer needs verifying again, with a ✅;
  - a cited file changed on the base branch alone, so merge the base branch in to verify it again here;
  - it was left as a draft, by whom, linking their `/okf leave-draft` comment;
  - the pull request doesn't change it, so it's verified in a terminal;
  - it's no longer a draft, with a ✅, or no longer in the pull request.
- **Under a record verified before, a folded "Why it needs verifying again" block says why**: when it was last verified, when the record was marked as changed and by whom, the reason a re-stamp recorded, such as the merge driver's, and what the branch changed, with times in words, in UTC.
  - Each cited file it names links to its file in the diff when the pull request changes it.
  - When the comment would be longer than GitHub takes, these blocks go first, then records' rows.
- **Once a draft waits to be verified here, the comment says what verifying means, then gives `/okf verify all` in a code block**, then `/okf leave-draft all` to merge drafts as drafts on purpose, unless the repo blocks drafts, then how to name some drafts, or verify in a terminal.
  - It's for a repo that verifies from GitHub with `okf-sign-off.yml` and `commands: true` (see [Signing off from GitHub](#️-signing-off-from-github)).
  - With no one in `okf.signers`, or when it can't be read, it says to run `okf verify` and push instead, so a repo without `okf-sign-off.yml` can use it too.
- **The comments job posts it once the pull request has a draft it changes, or a record to verify again**, then edits that same comment on each run, found by a hidden marker and the bot that posted it.
  - It never posts one on a pull request that never had either.
  - Its list is as of the commit its "As of" line links to.
    - `/okf leave-draft` edits it at once, marking each record it leaves, so long as the list is as of the pull request's head; a `/okf verify` run never edits it.
  - Once no draft is listed, it says "Nothing to verify" with a ✅, the commit, and when it checked.
    - While drafts are listed but none waits, such as when each was left as a draft, it says "Nothing blocks this pull request from merging."
    - A run that would change only that time leaves the comment alone.
  - It's posted with the workflow's `GITHUB_TOKEN`, as `github-actions[bot]`.
- **It holds a hidden line for each draft it marks "not verified" or left**, naming the record's text and the commit it was first listed at, and one naming the commit the list is as of.
  - A record's line also says `blocked` under `okf.drafts: block`, and `left`, with the login and the comment, once `/okf leave-draft` leaves it.
  - Another hidden line counts the records that wait but have no line, such as one left out for length, so the status never counts them as done.
  - `/okf verify` verifies only what those lines show, so `okf-sign-off.yml` needs this comment: a pull request without it signs nothing off from GitHub.
  - A record "verify again" marks gets a line too, of its own kind, so `/okf verify all` and the checkbox verify it, and `/okf leave-draft` never leaves it.
  - A record's line keeps its commit while the record's text and the files it cites stay the same.
    - When a cited file changed since that commit, or GitHub no longer has it, as after a force-push, the line moves to the head, so the record can be verified there.
    - Every other record the comment lists gets a listed line no sign-off reads, so its row and its commit last to the next run.
    - A record left out for length gets no line.
- **With `sign-off-checkbox: true` too, it offers a checkbox**, `Verify every record marked "not verified" or "verify again"`, after the rows and what verifying means, that verifies every record it marks so, as `/okf verify all` would, when checked, in a web browser or the GitHub mobile app (see [Signing off from GitHub](#️-signing-off-from-github)).
  - It shows only while someone is in `okf.signers` and a draft waits to be verified here that `/okf leave-draft` hasn't left, or a record is marked "verify again".
  - Each OKF check run writes it unchecked, while `/okf leave-draft` keeps it as it was.
- **A comment someone other than the bot ever edited is untrusted**, by its whole edit history.
  - The one exception is an edit that only checks or unchecks the box, or saves the text unchanged, which GitHub records as an edit too.
  - A sign-off refuses it, and the next run posts a new comment, keeping the commits of the newest text the bot alone wrote, then empties the old one of its marker.
- **The `⏳ OKF drafts` commit status lets a ruleset block the merge while drafts wait.**
  - It's `failure` while a draft the pull request changes waits to be verified or left with `/okf leave-draft`, naming how many, and `success` once none does, including on a pull request that never had a draft.
    - Under `okf.drafts: block`, a left record still counts, since the check fails until it's verified.
  - It's `error` when the run couldn't read the pull request or write the comment, saying to re-run the OKF check, and a run whose head moved on posts nothing, leaving it to the newer run.
  - `/okf leave-draft` posts it too, `success` once its edit leaves nothing waiting.
  - It's posted with `GITHUB_TOKEN`, so require it from GitHub Actions in the ruleset, which no one else's token can post as.
  - A ruleset requires it by its exact name, `⏳ OKF drafts`; okf-tools 0.6.0 and earlier posted it as `OKF drafts`.
    - When you upgrade, rename the required check in the same change that moves `okf-check.yml`'s ref and its okf-tools, from `okf-version` or your lockfile, or every pull request waits on a name nothing posts.
    - Move `okf-sign-off.yml`'s `okf-version` at the same time: until it moves, `/okf leave-draft` posts the old name, so re-run the OKF check after a leave to clear the new one.
    - If the status never shows up on a pull request, read the OKF check's own result: a check that stops before it lists the drafts, such as on a config error, skips the run that posts it.
- **A pull request from a fork never gets the `⏳ OKF drafts` status**, since a fork's token can't post one, so a ruleset that requires it blocks every pull request from a fork.
  - Require it only in a repo that takes no pull requests from forks, or whose maintainers move each one in.
  - To move one in, a maintainer reads its diff first, since its code then runs in this repo's CI with a token that can write, and then:
    - runs `gh pr checkout <number>`;
    - pushes it to a branch of this repo, such as `git push origin HEAD:<branch>`;
    - opens a pull request from that branch, which gets the comment and the status;
    - closes the fork's pull request with a link to the new one.
  - The commits keep their author.
- **`okf review-comments <file>` writes the comment and the status** from what `okf check --review-file` wrote, reading `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_EVENT_PATH`, and `GITHUB_SERVER_URL` for the links, as a GitHub Actions job sets them.
  - It exits `1` only when it can't read the file, the file isn't a list of findings, or GitHub refuses the `⏳ OKF drafts` status.
  - A run whose pull request has moved on to a newer push leaves the comment and the status to the newer run.

| Input               | Does                                                                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bundles`           | Bundle directories to check, one per line. Empty, the default, reads `okf.bundles` from the okf config.                                                                                   |
| `changed`           | Report only on the files the branch changed, as `--changed` does. `true` by default.                                                                                                      |
| `node-version`      | The Node version to run on, as `actions/setup-node` reads it. `lts/*` by default.                                                                                                         |
| `okf-version`       | A version of `@jjloneman/okf-tools` to run from npm. Empty, the default, runs the repo's own.                                                                                             |
| `review-comments`   | Keep one comment on the pull request listing its drafts and how to verify them, and post the `⏳ OKF drafts` status. `false` by default.                                                  |
| `sign-off-checkbox` | Offer a checkbox in the sign-off comment that verifies every draft marked "not verified" when checked. Needs `review-comments`, and `checkbox` in `okf-sign-off.yml`. `false` by default. |
| `strict`            | Fail on warnings too, as `--strict` does. `false` by default.                                                                                                                             |

### ✍️ Signing off from GitHub

A second reusable workflow signs a pull request's drafts off for the person who asks, from a comment on the pull request, a check of the sign-off comment's box, or a run on the Actions tab, so verifying needs no terminal. `okf init --sign-off-environment <name>` writes its caller, `.github/workflows/okf-sign-off-caller.yml`, with the environment that holds the app's secrets, and refreshes it on each `okf init` (see [Setting up](#-setting-up)):

```yaml
# Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh it.
# It keeps the workflow's and the job's names and the job's `with:`
# inputs, and rewrites the rest, the triggers and comments included.
name: ✍️ OKF sign-off
on:
  issue_comment:
    types:
      - created
      - edited
  workflow_dispatch:
    inputs:
      paths:
        default: all
        description: The records to sign off, from the repo root, split by commas; or all, for every record the sign-off comment lists as ready.
        required: true
        type: string
      pull-request:
        description: The pull request's number.
        required: true
        type: number

# Nothing by default; the job grants what the called workflow's jobs ask
# for, or GitHub fails the whole run before it starts.
permissions: {}

jobs:
  sign-off:
    name: ✍️ Sign off
    permissions:
      pull-requests: write
      statuses: write
    secrets:
      OKF_SIGN_OFF_CLIENT_ID: ${{ secrets.OKF_SIGN_OFF_CLIENT_ID }}
      OKF_SIGN_OFF_PRIVATE_KEY: ${{ secrets.OKF_SIGN_OFF_PRIVATE_KEY }}
    uses: jjloneman/okf-tools/.github/workflows/okf-sign-off.yml@<commit SHA> # v<version>
    with:
      checkbox: true
      commands: true
      environment: okf-sign-off
      manual: true
      okf-version: <version>
```

- **Comment on the pull request's conversation**, with a first line of `/okf verify all`, or `/okf verify` and the records to sign off from the repo root, split by commas, such as `/okf verify docs/a.md, docs/b.md`.
  - The command takes any case, and a path set as code.
  - Spaces don't split paths, and the rest of the comment is yours.
  - Only a new comment counts, never an edit, and only on a pull request.
    - Any other comment does nothing.
  - Anyone's command starts the job, which checks the signer and only prints why for anyone else.
    - Any other comment starts no job.
  - Once the signer is checked, the run reacts to the comment:
    - a thumbs up when every record asked for was done;
    - a thumbs down otherwise, beside a comment that says why.
  - No reaction means it stopped before then, or a newer command of yours replaced it: look at the Actions tab.
  - Deleting the command while its run waits doesn't stop it.
  - It needs `review-comments: true` in `okf-check.yml`, whose comment on the pull request lists its drafts and gives the line to post (see [In GitHub Actions](#-in-github-actions)).
- **Or check the box in the sign-off comment**, `Verify every record marked "not verified" or "verify again"`, in a web browser or the GitHub mobile app, to verify every record it marks so, as `/okf verify all` would.
  - The box an older OKF check wrote, `Verify every draft marked "not verified"`, works the same.
  - It needs `sign-off-checkbox: true` in `okf-check.yml`, `checkbox: true` here, and `edited` in the caller's `issue_comment` types, as the example has.
  - The run reads the comment's edit history for your check, at the time GitHub's event names, so it verifies only for the person who checked it.
    - An edit that changes anything else, or unchecks it, does nothing.
    - If the history doesn't show the check yet, it says so on the pull request: uncheck the box and check it again.
  - It reacts to nothing, since the comment is the bot's, and says why on the pull request when it refuses a record, as a comment's run does.
  - The box stays checked until the next OKF check rewrites the comment, such as the one the verifying commit starts; to ask again before then, uncheck it and check it again.
  - It ends quietly for an edit of any comment but the one the OKF check keeps now; for anyone `okf.signers` doesn't name, the run fails, saying why only on the Actions tab.
- **Or leave records as drafts the same way**, with a first line of `/okf leave-draft all`, or `/okf leave-draft` and the records, such as `/okf leave-draft docs/a.md`.
  - The lines after it can say why.
  - A comment runs every check below that a sign-off runs on the sign-off comment's line, then writes `left` with who asked on each record's line, rewrites its row, the heading's count and the line under it, and posts the `⏳ OKF drafts` status (see [In GitHub Actions](#-in-github-actions)).
    - It refuses when the sign-off comment lists the drafts as of an older commit than the pull request's head, or an older OKF check wrote it in other words: wait for the OKF check on the latest commit, then ask again.
    - It edits the comment once, with the job's own `GITHUB_TOKEN`, so the comment stays `github-actions[bot]`'s alone and a sign-off still trusts it.
    - It posts `success` only once it reads the comment back at the head with nothing left waiting, and checks once more after, so a CI run that rewrote the comment meanwhile doesn't leave a stale `success`.
    - It refuses when its edit would make the comment longer than GitHub takes: leave fewer records at once.
  - It commits nothing.
  - A record already left at its current text counts as left, so asking twice does no harm, and a comment still posts the status.
  - It refuses a record the repo blocks drafts for with `okf.drafts: block`, since it can't merge as a draft: verify it instead.
- **Or post that comment from a terminal with `okf leave-draft`**, which runs GitHub's [`gh` CLI](https://cli.github.com), signed in as you, so the comment is yours.
  - Without `--yes`, it lists the drafts the sign-off comment marks "not verified" and asks which to leave, then to confirm.
    - A draft already left, or one `okf.drafts: block` blocks, is shown but can't be picked.
  - `okf leave-draft --yes all`, or `--yes` with the records' paths from the repo root, posts with no prompts; `--yes` alone, or paths without it, is a usage error, as for `okf verify`.
    - `--dry-run` with `--yes` makes every check and prints the comment, posting nothing.
  - It finds the current branch's one open pull request, whose head must be your `HEAD`, or the one `--pr <number>` names.
  - It refuses before posting when `gh` isn't installed or is signed in as a bot, the pull request is closed or from a fork, the sign-off comment is missing or as of an older commit, or a path isn't a draft it can leave.
  - It reads the pull request's head again just before posting, and stops if it moved.
  - It prints the comment's link, then the run answers it as above, if the caller sets `commands: true`, and `⏳ OKF drafts` updates once that run finishes.
  - Its list comes from the sign-off comment as posted; the run still checks it against the comment's edit history, and decides.
  - It exits `2` when the sign-off comment has no draft to offer the prompts or `--yes all`, as `okf verify --yes` does with nothing to verify.
- **Or run it from the Actions tab, from the default branch,** with the pull request's number, and the records to sign off, split by commas, or `all` in any case.
- **It signs a record off only when:**
  - whoever ran it has write access, and `okf.signers` on the default branch maps their login to the actor they sign as, whatever the login's case;
    - so a pull request can't add its own author.
  - the run started from the default branch, whose copy of the workflow is the reviewed one, as a comment's always does, and is a first attempt;
    - since a re-run keeps the first run's sender whoever re-runs it.
  - a comment's sender is its author, whom GitHub names;
  - the pull request is open, and its branch is in the same repo;
  - the sign-off comment from `review-comments: true` (see [In GitHub Actions](#-in-github-actions)) marks the record "not verified" or "verify again", on a hidden line naming the record's text at the pull request's head, and no one but the bot ever edited that comment, but to check or uncheck its box;
    - so nothing is signed off that changed after the comment showed it.
  - the comment showed that line, unbroken since, from before the second the run started, or the command's comment was posted, or the box was checked;
    - so a run that waited in the queue signs nothing its starter couldn't have read.
  - `all` skips a record `/okf leave-draft` left on its line, but naming it signs it, unless it was left at or after the second you asked, so no one overrides a choice they couldn't have seen.
  - and every file in the repo the record's `sources` cite is the same at the head as at the commit the record's line names, the one the comment first listed it at;
    - so a change to a cited file that the comment never showed isn't signed over.
    - Check the record against the file, then ask again once the OKF check has run, which lists it again at the head, or verify it in a terminal: run `okf verify` and push.
    - A comment from an older OKF check has no such lines, so a sign-off is refused until the OKF check runs again; use the same release for `okf-check.yml` and `okf-sign-off.yml`.
- **It refuses every other record**, and says why in a comment on the pull request, as it does for `all` when the comment marks no record "not verified" or "verify again", or when the pull request has no sign-off comment.
  - A run that fails the branch, re-run or signer checks only prints why on the Actions tab, so no one else can make the app comment.
- **It never checks the pull request out.**
  - It reads each record at the head through GitHub's contents API, and signs it off in memory as `okf verify --yes --by <actor>` would.
    - It refuses each record `okf verify` would refuse or skip, such as a symlink, or one already verified that the comment doesn't mark "verify again", so one doesn't stop the rest.
    - A record marked "verify again" gets a new sign-off, as `okf verify` gives one whose cited file changed.
  - It commits the rest in one commit through GitHub's API, only while the branch is still at the head it read them at.
    - So a branch that moved on meanwhile refuses the commit.
    - The pull request's checks run on it, and the next OKF check updates the sign-off comment.
  - A record over 1 megabyte is refused, since the contents API sends no more, and so is one GitHub fails to send, each on its own.
  - It reads `okf.signers` at the default branch's commit when the job runs, found by the branch's exact ref.
    - So no branch or tag named like the default branch can stand in for it.
    - Someone taken out of it while the run waited no longer signs.
- **Grant the calling job `pull-requests: write` and `statuses: write`,** as the example does, which the job passes to `okf sign-off` as `OKF_ACTIONS_TOKEN`, so `/okf leave-draft` can edit the sign-off comment and post the `⏳ OKF drafts` status as `github-actions[bot]`; the app's token makes every other call.
- **It commits with a GitHub App's token**, since a commit made with `GITHUB_TOKEN` starts no workflow, so the required checks would never report on the sign-off commit.
  - Create an app with read and write access to contents and pull requests, and read access to actions, for when a manual run started, and install it on the repo.
  - Create an environment, such as `okf-sign-off`, that only the default branch may deploy to, and store the app's client ID and private key in it as `OKF_SIGN_OFF_CLIENT_ID` and `OKF_SIGN_OFF_PRIVATE_KEY`.
    - A run started from another branch, whose copy of the workflow anyone with write access can change, never gets them.
    - A private repo needs a plan that has environments.
    - Store them in the environment only, never as repository or organization secrets, which a run from any branch can read, and which a secret missing from the environment falls back to.
  - Pass both secrets by name, as the example does, since GitHub gives a reusable workflow only the secrets its caller passes, environment secrets too.
    - The caller's job can't name an environment, so its `${{ secrets.OKF_SIGN_OFF_CLIENT_ID }}` is empty; the called job's environment supplies the value.
    - A caller that leaves one out fails before the job starts.
    - One the environment lacks, such as when `environment` names the wrong one, reads as empty, and the token step fails saying its `client-id` or `private-key` "must be set to a non-empty string": check the environment's name and its secrets.
  - Pin a release newer than 0.2.0.
    - 0.2.0's `okf-sign-off.yml` declares no secrets, so GitHub refuses the `secrets` block, and without it the token step reads an empty client ID.
  - The commit is the app's bot user's, and GitHub signs it, so it shows as verified; the record's `verified` entry names the person.
- **It runs okf-tools from npm at `okf-version`**, and never the pull request's own code.
  - Then it checks it with `npm audit signatures`, which fails on a package whose registry signature, or provenance where it has one, doesn't verify.
  - It doesn't require provenance, so the install also takes no package published in the last 7 days, except okf-tools itself, which leaves time for a bad release to be found.
  - The install needs Node 22.9 or later.
  - `okf-version` is required, and should be the release the workflow's commit is tagged with, since the workflow and `okf sign-off` change together.
- **Only a run of `workflow_dispatch` or `issue_comment` signs anything**; every input is off by default.
  - `issue_comment` always runs the default branch's copy of the caller.
    - So the comment command works only once that copy lists the trigger and its `okf-version` has the command.
  - Every comment on an issue or pull request starts a run of the caller, whose job is skipped unless it's a command.
    - With `edited` in its types, every edit of one does too, and the job runs only for a person's edit of the bot's sign-off comment that leaves its box checked.
- **One run at a time signs each pull request for each person**, from a comment, a check of the box or a manual run.
  - GitHub keeps only the newest run waiting behind each, and cancels the one it replaces, which posts nothing: ask again.
  - Someone else's command never cancels yours.
  - When two runs overlap, such as two people's, each commits only over the head it read.
    - So a run whose branch moved on after it read it is refused, and says to ask again.

| Input          | Does                                                                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkbox`     | Verify every record marked "not verified" or "verify again" when someone checks the sign-off comment's box, from the caller's `issue_comment` with `edited` in its types. `false` by default. |
| `commands`     | Sign off from a new `/okf verify` comment on a pull request, or leave drafts from a `/okf leave-draft` one, from the caller's `issue_comment`. `false` by default.                            |
| `environment`  | The environment that holds the app's secrets, which only the default branch may deploy to. Required.                                                                                          |
| `manual`       | Sign off from a run of the caller's `workflow_dispatch`, with the inputs `pull-request` and `paths`. `false` by default.                                                                      |
| `node-version` | The Node version to run on, as `actions/setup-node` reads it. `lts/*` by default.                                                                                                             |
| `okf-version`  | The version of `@jjloneman/okf-tools` to run from npm. Required.                                                                                                                              |

| Secret                     | Holds                                                     |
| -------------------------- | --------------------------------------------------------- |
| `OKF_SIGN_OFF_CLIENT_ID`   | The app's client ID, stored in `environment`. Required.   |
| `OKF_SIGN_OFF_PRIVATE_KEY` | The app's private key, stored in `environment`. Required. |

- **`okf sign-off` is the command the workflow runs.**
  - It reads the run's event, and commits through GitHub's API with the workflow's token.
  - Never run it yourself.

### 📋 Listing what needs verifying

A third reusable workflow keeps one issue, "📝 OKF records to verify", listing every record on the default branch that needs verifying, so one that merged as a draft, or whose cited file changed later, isn't forgotten. `okf init --dashboard` writes its caller, `.github/workflows/okf-dashboard-caller.yml`, and every `okf init` refreshes it (see [Setting up](#-setting-up)):

```yaml
# Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh it.
# It keeps the workflow's and the job's names, the push branches and the
# job's `with:` inputs, and rewrites the rest, comments included.
name: 📋 OKF dashboard
on:
  push:
    branches:
      - main
  workflow_dispatch: {}

# Nothing by default; the job grants what the called workflow's jobs ask
# for, or GitHub fails the whole run before it starts.
permissions: {}

jobs:
  dashboard:
    name: 📋 OKF dashboard
    permissions:
      contents: read
      issues: write
    uses: jjloneman/okf-tools/.github/workflows/okf-dashboard.yml@<commit SHA> # v<version>
```

- **A record is listed when no signer's sign-off holds:**
  - no signer has verified it;
  - it changed since a signer verified it;
  - a file it cites changed since it was verified;
  - its newest sign-off is dated ahead of the clock.
- **A signer is `okf.verifiedBy` or anyone in `okf.signers`**, and a current sign-off by any one of them takes the record off the list. With neither set, the run fails and says so.
- **Each row says why the record needs verifying**, with a link to it, and folds what changed since it was last verified under it.
- **The issue opens when a record first needs verifying and closes once none does.** The same issue opens again the next time one does.
  - Close it yourself and it stays closed until the list changes.
  - To turn the dashboard off, delete the caller, then close the issue.
- **Don't edit the issue.** After anyone but `github-actions[bot]` does, the next run opens a new one and closes the old.
  - Checking or unchecking a record's box, with `checkbox: true`, is the one exception.
- **As `okf init` first writes it, the issue only lists**, and you verify elsewhere, such as with [`okf verify`](#-usage).
  - To verify from the issue itself, add a box to each record (see [Signing off from the dashboard](#-signing-off-from-the-dashboard)).
- **It needs issues turned on in the repo**, and no app or secret without the boxes: the job's own `GITHUB_TOKEN` writes the issue, with `issues: write`.
- **The text stops at 60,000 characters.** The folded changes are left out first, then the last rows, with a count of the rest and the [`okf status`](#-status) command that lists them.
- **See the issue's text without writing anything** by running `okf dashboard --dry-run` in a checkout.
  - Commit the records first, since it lists what the checked-out commit holds.

| Input          | Does                                                                                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkbox`     | Add a box to each record, and verify those a signer checks (see [Signing off from the dashboard](#-signing-off-from-the-dashboard)). `false` by default.               |
| `environment`  | For `checkbox`: the environment that holds the app's secrets, which only the default branch may deploy to.                                                             |
| `node-version` | The Node version to run on, as `actions/setup-node` reads it. `lts/*` by default.                                                                                      |
| `okf-version`  | A version of `@jjloneman/okf-tools` to run from npm, with `okf dashboard` in it. Empty, the default, runs the one the pnpm lockfile installs. `checkbox` needs it set. |

### ✅ Signing off from the dashboard

With `checkbox: true`, each record on the dashboard has a box. Checking it verifies that record as you, on one pull request that holds every record verified this way; merge it to finish. To turn it on:

1. Set up the GitHub App and its environment, as [Signing off from GitHub](#️-signing-off-from-github) says. The same app and environment serve both.
2. Run `okf init --dashboard`, if the repo has no dashboard yet.
3. Add `checkbox: true` and `environment: <name>` under `with:` in `.github/workflows/okf-dashboard-caller.yml`.
4. Run `okf init` again, which adds the trigger, the secrets and the version the boxes need:

```yaml
# Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh it.
# It keeps the workflow's and the job's names, the push branches and the
# job's `with:` inputs, and rewrites the rest, comments included.
name: 📋 OKF dashboard
on:
  issues:
    types:
      - edited
  push:
    branches:
      - main
  workflow_dispatch: {}

# Nothing by default; the job grants what the called workflow's jobs ask
# for, or GitHub fails the whole run before it starts.
permissions: {}

jobs:
  dashboard:
    name: 📋 OKF dashboard
    permissions:
      contents: read
      issues: write
    secrets:
      OKF_SIGN_OFF_CLIENT_ID: ${{ secrets.OKF_SIGN_OFF_CLIENT_ID }}
      OKF_SIGN_OFF_PRIVATE_KEY: ${{ secrets.OKF_SIGN_OFF_PRIVATE_KEY }}
    uses: jjloneman/okf-tools/.github/workflows/okf-dashboard.yml@<commit SHA> # v<version>
    with:
      checkbox: true
      environment: okf-sign-off
      okf-version: <version>
```

- **Checking a box says you read that record and it's right.** Only someone in `okf.signers` with write access can, in a web browser or the GitHub mobile app.
- **The pull request is from the branch `okf-sign-off/dashboard`**, opened by the app, so its checks run as on any other.
  - Until it merges, its records are listed apart on the dashboard, as verified and waiting to merge.
  - The branch is rebuilt as one commit on the default branch each time what waits changes, so never push to it: anything else on it is lost.
  - To take one record off, edit it on the default branch. To decline them all, close the pull request, and the next run lists them again, to be checked again.
  - After you merge it, the next check opens a new one.
- **It verifies a record only when:**
  - the issue's edit history shows a person checking that box, and no one unchecking it since;
    - so a box that a workflow or an app checks verifies nothing.
  - no one but the bot had changed anything but a box in the issue before then;
  - `okf.signers` on the default branch names that person, and they have write access;
  - the record's text on the default branch is the one its row listed, and the row was there before the check;
  - every file in the repo the record's `sources` cite is the same as when its row was first listed.
- **Every run checks all of that again for each record still waiting**, so one that no longer passes, such as one edited on the default branch since, comes off the pull request.
  - It runs each time someone checks or unchecks a box, on each push to the default branch, and on each run from the Actions tab.
  - A merge in the moments before that run finishes can still bring in a sign-off of the older text. The record then shows as changed since it was verified, and goes back on the dashboard.
- **A check it refuses is unchecked**, and a comment on the issue says why.
  - A check by someone who may not verify is only unchecked, with no comment.
  - When a run fails, the box stays checked, and the next run tries again.
- **A check from a page that was out of date may not count**, when that page also changes other boxes: check the box again.
- **At most 100 records wait at once.** Merge the pull request, then check the rest.
- **The job that holds the app's key never checks the repo out.** It runs okf-tools from npm at `okf-version`, checked with `npm audit signatures`, and takes no other package published in the last 7 days. With `okf-version` set, the job that writes the issue installs okf-tools with the same 7-day limit. Installing from npm needs Node 22.9 or later.
  - The app needs read and write access to contents and pull requests, and no access to issues: the job's own `GITHUB_TOKEN` reads the issue and comments on it.
- **If CI requires a changeset or the like on every pull request**, skip the branch `okf-sign-off/dashboard` there, since a file you add to it is lost.

| Secret                     | Holds                                                                        |
| -------------------------- | ---------------------------------------------------------------------------- |
| `OKF_SIGN_OFF_CLIENT_ID`   | The app's client ID, stored in `environment`. Needed only with `checkbox`.   |
| `OKF_SIGN_OFF_PRIVATE_KEY` | The app's private key, stored in `environment`. Needed only with `checkbox`. |

### 📏 Rules

| Code | Rule                          | Severity | Finds                                                                                                                                                                                                                         |
| ---- | ----------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E002 | `frontmatter-parses`          | error    | Frontmatter that isn't valid YAML, isn't a mapping, has a tag YAML 1.2's core schema can't read, or has a near-miss fence (§4).                                                                                               |
| E004 | `subfolder-index-frontmatter` | error    | An `index.md` below the bundle root with frontmatter (§8).                                                                                                                                                                    |
| E005 | `log-date-heading`            | error    | A `log.md` `##` heading that isn't a real `YYYY-MM-DD` date (§9).                                                                                                                                                             |
| E006 | `log-frontmatter`             | error    | A `log.md` with frontmatter (§9).                                                                                                                                                                                             |
| E007 | `frontmatter-unique-keys`     | error    | A key given twice in one mapping, such as `~` beside `null`, as YAML 1.2's core schema reads keys (§4).                                                                                                                       |
| I201 | `stale`                       | info     | A record past its `stale_after` (§5.5).                                                                                                                                                                                       |
| I204 | `no-current-verification`     | info     | A record whose every `verified` event is older than its `generated.at`, which consumers read as unverified (§5.3); not a draft, which `T001` reports, nor one `H018` reports while that rule is on.                           |
| I205 | `no-attester`                 | info     | An Attested Computation with no `attester`, whose values consumers can't show as attested (§10.2).                                                                                                                            |
| W101 | `timestamp-format`            | warning  | A `generated.at`, `verified[].at`, `stale_after`, `sources[].last_modified`, or `usage_window` time that's neither a date-time with an offset nor a date, or a `usage_window` that isn't a `{ from, to }` mapping (§5, §5.1). |
| W102 | `generated-shape`             | warning  | A `generated` that isn't a mapping with a `by` (§5.2).                                                                                                                                                                        |
| W103 | `actor-format`                | warning  | A `generated.by`, `verified[].by`, or `sources[].author` in neither actor form (§7).                                                                                                                                          |
| W104 | `verified-event-shape`        | warning  | A `verified` event without both `by` and `at`, which consumers ignore (§5.2).                                                                                                                                                 |
| W105 | `status-value`                | warning  | A `status` other than `draft`, `stable`, or `deprecated` (§5.4).                                                                                                                                                              |
| W106 | `source-resource`             | warning  | A `sources` entry with no `resource`, which consumers ignore (§5.1, §11.2).                                                                                                                                                   |
| W107 | `source-id-unique`            | warning  | A `sources[].id` given twice (§5.1).                                                                                                                                                                                          |
| W108 | `footnote-source`             | warning  | A footnote whose label is no `id` of a `sources` entry with a `resource` (§5.1).                                                                                                                                              |
| W109 | `usage-window`                | warning  | A `sources[].usage_count` with no `usage_window`, shared or its own, to give its period (§5.1).                                                                                                                               |
| W110 | `tags-list`                   | warning  | `tags` written as one string or a mapping, not a list (§4.1).                                                                                                                                                                 |
| W111 | `computation-runtime`         | warning  | An Attested Computation with no `runtime` (§10.2).                                                                                                                                                                            |
| W112 | `computation-given`           | warning  | An Attested Computation with no `computation` and no fenced block in its `Computation` section, or with both (§10.3).                                                                                                         |
| W113 | `parameter-shape`             | warning  | A `parameters` entry without both `name` and `type` (§10.2).                                                                                                                                                                  |
| W114 | `contract-resource`           | warning  | An `executor` or `attester` that isn't a mapping with a `resource`, or an `executor.receipt` that isn't a list (§10.2).                                                                                                       |
| W115 | `link-target`                 | warning  | A link, inline or a reference definition, in a record or an `index.md` to a path in the bundle that doesn't exist, such as a deleted record's (§6.1).                                                                         |
| W116 | `path-target`                 | warning  | A path field that resolves to no file, or a root `license` that's neither SPDX nor a file (§6.2, §8.1).                                                                                                                       |
| W117 | `string-quoted`               | warning  | A `type`, `title`, `description`, `status`, or `okf_version` YAML would read as a number or boolean (§4).                                                                                                                     |
| W118 | `log-date-order`              | warning  | A `log.md` date heading newer than the one before it (§9).                                                                                                                                                                    |
| W119 | `path-root-fallback`          | warning  | A bare path field that resolves only from the bundle root, through v0.2's fallback; write it with a `/` (§6.2).                                                                                                               |
| W120 | `not-a-concept`               | warning  | Markdown with no frontmatter, or no `type`, which consumers skip (§3.2).                                                                                                                                                      |
| W122 | `date-only-trust-time`        | warning  | A `generated.at` or `verified[].at` with a date but no time (§5).                                                                                                                                                             |
| W123 | `superseded-by-status`        | warning  | A `superseded_by` on a record that isn't `status: deprecated`, where it means nothing (§5.4).                                                                                                                                 |
| W125 | `bundle-version`              | warning  | A bundle with no root `index.md`, or one without `okf_version` (§8.1).                                                                                                                                                        |
| W126 | `computation-one-fence`       | warning  | An Attested Computation's `Computation` section with more than one fenced block; consumers use the first (§10.3).                                                                                                             |

- **`okf check` runs every rule upstream's `validate.py` runs**, with its code, severity and wording, except `I203`, which notes every key outside the spec without an `x-` prefix; a key the spec doesn't define passes. The gaps in the numbering are upstream's own.

- **The path fields are `resource`, `sources[].resource`, `superseded_by`, and in an Attested Computation `computation`, `executor.resource` and `attester.resource`** (§6.2).
  - A `sources[].resource` with whitespace is a scope descriptor, not a path (§5.1), and a value YAML would read as a number or boolean isn't one either.
  - The rules from §10 run only on a record whose `type` is exactly `Attested Computation`.

- **A link resolves from its own file's folder**, or from the bundle root when it starts with `/` (§6), in every bundle.
  - v0.2's fallback to the bundle root is for path fields only (§6.2): in a bundle whose root `index.md` declares `okf_version` 0.2 or earlier, or no version, a bare path field that resolves only from the bundle root passes, and warns as `W119`.
  - A bare link that resolves only from the bundle root warns as `W115`; in a bundle declared v0.2 or earlier, `okf migrate` rewrites it.
- **A path is case-sensitive on every OS** (§6): a link to `/A.md` when only `a.md` exists is `W115`, on macOS and Windows too, whose disks would find it.

### 🔏 Trust rules

okf-tools' own rules, whose `T` codes upstream doesn't use:

| Code | Rule               | Severity                 | Finds                                                                                                                                                                                                                                                                                                                            |
| ---- | ------------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T001 | `draft`            | info, or as `okf.drafts` | A record still `status: draft`; one re-stamped since a sign-off names it, and says whether its text changed since the base branch, and which frontmatter keys did, naming the cited sources the branch changed when its text didn't, and quotes the reason it was re-stamped with, such as the merge driver's.                   |
| T002 | `verified-draft`   | warning                  | A `status: draft` record with a current sign-off, which `okf verify` would have set `stable`.                                                                                                                                                                                                                                    |
| T003 | `generated-ahead`  | warning                  | A `generated.at` later than now, as a wrong time zone writes it, which no sign-off made now passes.                                                                                                                                                                                                                              |
| T004 | `verified-ahead`   | warning                  | A `verified[].at` later than now, which would hide every change until then.                                                                                                                                                                                                                                                      |
| T005 | `self-verified`    | warning                  | A current sign-off by the actor in `generated.by`, so no one else has checked the record.                                                                                                                                                                                                                                        |
| T006 | `unstamped-change` | error                    | A body or frontmatter changed since the base branch, beyond formatting, whitespace and link repair, under a sign-off the base already held that still counts, naming the keys that changed.                                                                                                                                      |
| T007 | `source-changed`   | info                     | A file in the repo that `sources` cites, changed beyond its layout and where its named imports come from, an action pin moved within its major version, a rename with no change or a split the record follows, in a commit outside the history of the record's re-stamps and sign-offs; `okf verify` signs the record off again. |
| T008 | `source-gone`      | error                    | A file in the repo that `sources` cites, which git history has but the working tree doesn't, naming the new path when git renamed it with no change, or a module's with none but its layout and where its imports come from, or the modules a split moved its code to.                                                           |

### 🏠 House rules

- **Conventions the spec leaves open, which a repo turns on in `okf.rules`.**
  - Their `H` codes upstream doesn't use.
  - Every one is off until named, or until a preset, `recommended` or `recommended-tags`, turns it on.
- **`"recommended"` turns on every rule whose fix is safe to run with no one watching**, each at `error`, so CI catches drift and one `okf check --fix` clears it:
  - `tags-sorted`, `sources-sorted`, and `tags-layout` with `block`;
  - `key-order` with `type`, `title`, `description`, `resource` and `tags` first, as §4.1's template lists them;
  - `index-entry-missing`, `index-entry-order` and `index-entry-stale`;
  - `text-quoted`, `trust-quoted` and `link-definitions-sorted`.
- **It also turns on `unsigned-not-draft`, the one rule in it that `--fix` can't clear**, since making a record a draft is an edit for whoever changed it. Each finding says what to run or write.
- **The rules that need your judgment or your repo's options stay off under it**: `tags-vocabulary`, `tags-kebab-case`, `tags-count`, `tags-required`, `source-uncited`, `wikilink` and `issue-links`.

```json
{
  "okf": {
    "rules": "recommended"
  }
}
```

- **`"recommended-tags"` is `"recommended"` plus 5 to 10 kebab-case tags on every record**, for a repo that wants a search to find each one:
  - it adds `tags-required`, `tags-kebab-case`, and `tags-count` with a `min` of 5 and a `max` of 10, each at `error`;
  - `okf check --fix` can't choose tags, so to adopt it, retag the records it reports:
    - for too few or too many tags, by hand or by asking the `okf-record` skill to audit the bundle's tags (see [Choosing tags](#-choosing-tags));
    - for a tag that isn't kebab-case, by hand, since the audit takes only records outside the count;
  - a record with no tags gets two findings, one from `tags-required` and one from `tags-count`;
  - `tags-vocabulary` stays off, since it needs your own list: add it on top, as below;
  - why 5 to 10 is in [How many tags a record should have](docs/decisions/tag-count.md).
- **`"extends"` names either preset and adds your own settings on top**, as ESLint reads them:
  - a level alone, such as `"warn"`, keeps the preset's options;
  - `[level, { options }]` replaces them;
  - `"off"` turns the rule off.

```json
{
  "okf": {
    "rules": {
      "extends": "recommended-tags",
      "issue-links": [
        "error",
        { "url": "https://github.com/<owner>/<repo>/issues/" }
      ],
      "tags-layout": "warn",
      "tags-vocabulary": ["error", { "tags": ["checks", "cli", "spec"] }]
    }
  }
}
```

| Code | Rule                      | Options                                  | Finds                                                                                                          |
| ---- | ------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| H001 | `tags-required`           |                                          | A record with no tags.                                                                                         |
| H002 | `tags-sorted`             |                                          | Tags out of alphabetical order, at the first out of place.                                                     |
| H003 | `tags-kebab-case`         |                                          | A tag that isn't lower-case words of letters and digits joined by `-`.                                         |
| H004 | `tags-vocabulary`         | `tags`, the vocabulary; required         | A tag the vocabulary doesn't list.                                                                             |
| H005 | `tags-layout`             | `layout`: `block`, `flow`, or `any`      | `tags` written in the other layout; `any`, the default, finds nothing.                                         |
| H006 | `tags-count`              | `min` and `max`, by default `5` and `10` | A record with fewer or more tags.                                                                              |
| H007 | `index-entry-missing`     |                                          | A record no line in its nearest `index.md` links to.                                                           |
| H008 | `index-entry-stale`       |                                          | A record whose index line differs from the title and description it now has.                                   |
| H009 | `index-entry-order`       |                                          | A record whose index line sorts before the line above it, by title ignoring case.                              |
| H010 | `source-uncited`          |                                          | A `sources` entry no footnote in the body cites by its `id`.                                                   |
| H011 | `wikilink`                |                                          | A `[[wikilink]]` in a record's body, which OKF doesn't read as a link (§6.1).                                  |
| H012 | `key-order`               | `order`, the keys to put first; required | A top-level key out of that order; keys it doesn't list belong after it, as they were.                         |
| H013 | `sources-sorted`          |                                          | A `sources` entry whose `id` sorts before the one above it, at the first out of place.                         |
| H014 | `issue-links`             | `url`, the issues' URL; required         | An issue cited as `#N` in a record's body, outside code, HTML comments and tags, that no link there points to. |
| H015 | `text-quoted`             |                                          | A top-level `title` or `description` written unquoted, or one there or in a source that a ` #` cuts short.     |
| H016 | `trust-quoted`            |                                          | A `by` or `at` written unquoted, in `generated` or a `verified` event.                                         |
| H017 | `link-definitions-sorted` |                                          | The link definitions ending a record's body, such as `[#12]: <url>`, out of order by label.                    |
| H018 | `unsigned-not-draft`      |                                          | A record no current sign-off covers, whose `status` isn't `draft` or `deprecated`.                             |

- **`warn` reports a warning, and `error` an error,** which fails the run.
- **A name, level, or option `okf check` doesn't know is refused**, so a typo can't turn a rule off unnoticed.
- **The index rules judge an index as `okf index` would write it**, so running `okf index` clears them.
  - Each reports on the record, naming its index line, so `--changed` catches a record a branch retitled.
  - An index `okf index` can't read is reported under each index rule turned on.
  - A line linking to a record that's gone is `W115`'s.
- **`issue-links` judges a link by its target**, whatever its text: `url` then the number, such as `https://github.com/<owner>/<repo>/issues/` then `12`.
  - Under a `url` ending in `issues/`, the same number under `pull/` counts too, since GitHub redirects between them.
  - It reports each issue once, at its first mention.
  - A `#N` inside a link's text, a reference-style link's only when the record defines its label, in code, fenced or indented, in a `<pre>`, `<script>`, `<style>` or `<textarea>` block or one that starts with `<?`, `<!X` or `<![CDATA[`, in a link reference definition's title, on a line inside a paragraph that only looks like a link reference definition, right after a letter, a digit, a `/`, a `#` or `&`, as in `owner/repo#12`, or followed by a letter, a digit, or a `-` and one of those, isn't one.
  - An autolink, `<url>`, counts as a link.
  - `okf check --fix` links it reference-style: `#12` becomes `[#12]`, with `[#12]: <url>12` at the end of the record.
  - A `## Links` line on what the issue settled is still yours to write.
- **`text-quoted` and `trust-quoted` ask for quotes, of either kind,** since an unquoted value can read as something else (§4):
  - `1.0` and `true` read as a number and a boolean under YAML 1.2, and `null`, `~` or nothing as no value at all (§11.2);
  - a `: ` or ` #` inside a value breaks it, or cuts it short.
  - `text-quoted` says when a ` #` cuts a `title` or `description` short, in a record or in its `sources`: YAML reads `title: Fix issue #12 in the parser` as "Fix issue", and the rest as a comment.
    - Quote the whole text by hand, or only the value if the rest is a comment.
  - A block scalar, `>-` or `|`, reads as written, and so does a null or empty value, so neither is reported.
- **`link-definitions-sorted` reads only the run of definitions that ends the body**: each on one line, unindented, with nothing but blank lines between them.
  - Labels sort as Markdown matches them, ignoring case, with a run of digits by its value, so `[#9]` comes before `[#10]`, and the rest by code unit, with no locale.
  - A footnote's definition isn't one, and stays where it is.
- **`unsigned-not-draft` finds a record that needs a sign-off but doesn't say so.** Without `status: draft`, the sign-off comment on a pull request doesn't list it, and the `⏳ OKF drafts` status doesn't wait for it.
  - It reports a record that's `stable`, has no `status`, or has one OKF doesn't define, when it:
    - changed after it was signed off;
    - was never signed off by anyone `okf.verifiedBy` or `okf.signers` names;
    - or has a `generated.at` or a sign-off dated later than now, or a sign-off whose time can't be read.
  - It passes a `draft`, a `deprecated` record, and one that any of those signers signed off and no one changed since, even when a file it cites changed or its `stale_after` passed.
  - **To clear it on a record you edited, or one whose `generated.at` is later than now**, run `okf touch --draft`.
  - **To clear it on any other record no one edited**, write `status: draft` by hand, so `generated` still says who wrote the text and when.
  - **To clear it on a record whose status OKF doesn't define**, write `status: draft` by hand, since `okf touch --draft` keeps that status. The finding says when to run `okf touch` after.
  - It finds nothing when the config names no signer. When a signer it names isn't an actor, such as `Ann Lee`, `okf check` and `okf format` refuse to run, and say which.
  - Taking a signer out of the config, or respelling one, makes it report every record only they signed off.
  - An okf-tools older than the rule refuses a config that names it. So in a repo whose workflow runs another version than its `package.json`, update both before you name the rule.
- **A footnote with no source and a broken link are spec rules**, `W108` and `W115`, since upstream checks both, so both tools warn on the same files.
  - The spec doesn't call either malformed: a footnote's label is only the join key into `sources` (§5.1), and a consumer must accept a broken link (§6.1, §11.2). A warning never rejects the bundle, so neither rule breaks that.

### ⚙️ Config rules

okf-tools' rule about the okf config itself, whose `C` code upstream doesn't use:

| Code | Rule              | Severity | Finds                                                                                                                |
| ---- | ----------------- | -------- | -------------------------------------------------------------------------------------------------------------------- |
| C001 | `unknown-setting` | warning  | A key of the okf config that isn't a setting, which okf-tools ignores, naming the closest setting when one is close. |

```text
[okf] package.json:12: warning C001 unknown-setting: "rulez" in the `okf` key isn't an okf setting, so okf-tools ignores it. The closest setting is `okf.rules`.
```

- **The finding is on the key's own line, in the file that holds the config**, `okf.config.json` or `package.json`, so its `path` is the one finding outside the bundles.
  - It's reported before the bundles' findings, on every run, under `--changed` and `--bundle` too, since the key is ignored whatever the run checks.
  - `--fix` leaves it, since the closest setting is a guess.
- **It names a setting only when the key is close enough to be a misspelling**: `rulez`, `bundle` and `verifiedby` each name one, and `include` doesn't name `exclude`.
- **`$schema` is no finding in `okf.config.json`**, where an editor reads it; under `package.json`'s `okf` key it is one.
- **A run that stops because the config names no bundle names each key that isn't a setting**, such as a misspelled `bundles`, since it stops before it checks anything; so does every other command you run in a checkout that needs a bundle, `okf init` apart, though not the GitHub sign-off.
- **It's a warning, not an error**, so a config that names a setting a later release adds still works on an older one, and only `--strict` fails.

### 🧹 Fixes

```sh
# Fix what has one obvious fix, then report the rest
pnpm okf check --fix

# The same
pnpm okf format --changed
```

- **`okf check --fix`, or `okf format`, fixes the house-rule findings that have one obvious fix**, and a `T008` that names where git renamed a source with no change.
  - Then it reports what's left, with the exit code `okf check` would give.

```text
[okf] Fixed docs/decisions/a.md.
[okf] Fixed docs/decisions/index.md.
[okf] 12 files checked: 0 errors, 0 warnings, 0 info.
```

| Rule                      | Fix                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tags-sorted`             | Sorts `tags` in place, flow or block, keeping each tag's quotes.                                                                                                                            |
| `tags-layout`             | With `block`, rewrites a flow list as a block list; a comment after it moves to `tags:`.                                                                                                    |
| `sources-sorted`          | Sorts `sources` by `id`, moving each entry as written, comments inside it included.                                                                                                         |
| `key-order`               | Moves each top-level key, with its lines, into the order `order` lists.                                                                                                                     |
| `index-entry-missing`     | Writes the record's nearest `index.md` as `okf index` would.                                                                                                                                |
| `index-entry-stale`       | The same.                                                                                                                                                                                   |
| `index-entry-order`       | The same.                                                                                                                                                                                   |
| `issue-links`             | Writes each bare `#N` as `[#N]`, and defines `[#N]: <url>N` once at the end of the record.                                                                                                  |
| `link-definitions-sorted` | Sorts the definitions ending the body by label, dropping the blank lines between them; it runs after `issue-links`, so the lines it adds land in order.                                     |
| `text-quoted`             | Quotes the value as written, in double quotes, or single ones when it holds a `"`, as Prettier leaves them.                                                                                 |
| `trust-quoted`            | The same.                                                                                                                                                                                   |
| `source-gone`             | Points the `resource` at the path git renamed the file to with no change, keeping its quotes, and rewrites the old path wherever the entry's `title` or its footnote's definition names it. |

- **It fixes only what `okf check` reported**, so `okf.rules` and `okf.exclude` decide what it touches.
  - Under `--changed`, it fixes the files the branch changed, the indexes that list them, and the records reported for citing a changed file.
  - It fixes a record with a `T007` finding too, and once the fix is committed the finding stays, since only a re-stamp or a sign-off counts as the record having seen its sources.
  - It stays before the fix is committed, too: an uncommitted fix leaves `generated` and `verified` as they were, so an uncommitted change to the source still counts.
  - An index fix writes the index as `okf index` would, so its other stale lines and its tag index are synced too.
- **It never changes what `generated` or `verified` say**, only how their `by` and `at` are quoted, and commits nothing.
  - Every fix leaves a sign-off holding: a frontmatter fix changes only quotes, layout, order or a renamed path, an index fix changes no record, and linking an issue, sorting the link definitions or rewriting a renamed path in a footnote's definition is a link repair, which `T006` passes.
  - A merge where one side only quoted values keeps the sign-off too, since `okf merge-driver` reads a quoted value as the same value.
- **It refuses what it can't fix without changing a meaning**, and keeps the finding:
  - a value that would read as something else quoted, such as `title: 1.0`, which you quote by hand if text was meant;
  - a value carrying an anchor or a tag;
  - a `title` or `description` that a ` #` cuts short, since okf can't tell a comment from text you meant to keep;
  - a label defined twice at the end of the body, or a sort that would move one definition's title past another's, since a title counts as text, so moving it would need a new sign-off.
- **It moves text as written**, with no YAML round-trip.
  - So a fixed record's diff shows only the fix.
  - Every key is kept, unknown and `x-` keys included.
- **It refuses what it can't move safely**, naming the file and why on stderr, and keeps its findings, which decide the exit code:
  - frontmatter `okf verify` would refuse, such as YAML that isn't valid;
  - a `tags` list that's an alias, has an anchor, a tag or a comment among its tags, or holds anything but single values on one line each;
  - a `sources` list that's an alias or a flow list, has a comment among its entries, or has entries at different columns;
  - or an entry with no `id`, a tag, an anchor or an alias inside it, or a block scalar last;
  - keys with a comment line between two of them;
  - an issue whose `[#N]` is defined already as a link somewhere else, or whose definition would land in a code block or a comment left open;
  - an issue whose brackets could change the text around it: right after a `\`, a `!` or a `]`, right before a `(` or a `[`, before a `:` at the start of a line, on a line indented as code, inside other brackets, inside an HTML block, or inside a tag that runs past its line;
  - a renamed source's `resource` that an alias names, that carries an anchor, or that's a block scalar, or a new path with a character other than a letter, a digit, `_`, `-`, `.` or `/`, which `T008` names from the repo root instead.
- **It writes as `okf verify` does:** never through a symlink, only over a file still holding the text it checked, and all or nothing.
- **Prettier leaves its output alone,** at Prettier's defaults, so a repo can run both.
- **Under `--format json`**, the fixes print on stderr and the report of what's left on stdout.
- **With `--dry-run`**, it prints each fix as a diff and `Would fix <file>.`, writes nothing, and reports what a real run would leave, with its exit code.

## 🧭 Agents

- **Much OKF authoring now happens in a chat with a coding agent, and the non-interactive mode exists for that:**
  - the owner edits a record with the agent until it meets their bar;
  - then asks the agent to verify it, which it does with `--yes`.

`okf init` writes this block into `AGENTS.md`, between its markers, and refreshes it when run again:

```md
<!-- Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh
this block, and keep the repo's own rules outside it. -->

## OKF records

The Markdown files in the folders that `bundles` lists in the okf config,
`okf.config.json` or the `okf` key of `package.json`, are Open Knowledge Format
records, whose sign-offs okf-tools tracks.

- **Run `okf guide` before you add, edit, move or verify a record**, through the
  repo's package manager, such as `pnpm exec okf guide`. It prints the full
  rules for the installed version, such as which edits need no re-stamp.
- **Start a record with `okf new`**, and re-stamp one you edit, its frontmatter
  included, with `okf touch`. Never type `generated` by hand.
- **When only a file a record cites changed, don't re-stamp it.** If the record
  still holds, tell the person it needs signing off again.
- **Never add or change a `verified` entry yourself.** Run `okf verify --yes`
  only when the person asks, naming the records they approved, and never as a
  side effect of an edit.
- **Run `okf check` after editing records**, and fix the errors it reports in
  them before you hand back.
- **This repo's own rules on a record's `status` and `tags` win** over the
  guide's.
```

- **The block is short because agents load `AGENTS.md` on every task**: it holds the rules an agent must not miss, and points at `okf guide` for the rest.
- **`okf guide` prints the rules in full, such as which edits need no re-stamp and how to choose tags, then each command and when an agent may run it, from the version installed in the repo**, so an agent reads guidance that matches its commands.
  - It prints Markdown with no `[okf]` prefix, reads nothing, and exits `0`, or `1` when given any argument but `--help`.

- **The agent signs as the person** (the configured `okf.verifiedBy`), since the approval is theirs.
- **A repo that wants a stricter rule can say so** in its own agent instructions, outside the block.
  - The block says the repo's own rules on a record's `status` and `tags` win over the guide's.

### 🧩 Skills

`okf init` also installs three [Agent Skills](https://agentskills.io) in `.claude/skills`, where Claude Code finds them, from the installed version:

| Skill              | Use it to                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `okf-record`       | Draft or edit a record: start it with `okf new`, re-stamp it with `okf touch --draft`, and leave it a draft; or audit a bundle's tags. |
| `okf-review`       | Summarize what changed in each record since its last sign-off, from `okf status` and `okf diff`, for the owner.                        |
| `okf-architecture` | Create, update, or audit a `type: Architecture` record, written from the code it lists in `sources`.                                   |

- **No skill writes `verified`; only `okf verify` signs a record off.**
  - The person signs a record off with `okf verify`, or an agent runs `okf verify --yes` when they ask it to, naming the records.
- **No skill types a timestamp:** `okf new` and `okf touch` stamp `generated` from the clock.
- **For what goes in a record**, such as sources, footnotes, and types, `okf-record` points at upstream's [okf-generate](https://github.com/open-knowledge-format/open-knowledge-format/tree/527e81aff55992be21507e97004286789126f88c/skills/okf-generate) skill.
  - It also says to cite in `sources` the repo files a record was written from, so `okf check` warns when one changes.
  - Where okf-generate records a `human:<id>` verification when the person confirms the content, okf-tools leaves every sign-off to `okf verify`.
- **`okf guide` lists each skill** and when to load it.
- **`okf init` rewrites a changed skill whole**, so to change one:
  - copy it to a folder with another name;
  - set its `name` to match;
  - and delete its `Written by` line.
- **To install none of them**, run `okf init --skip skills` (see [Setting up](#-setting-up)).

The full reasoning is in [Which skills okf-tools ships, and how okf init installs them](docs/decisions/skills.md).

### 🪝 Claude Code hook

`okf init --claude-hook` adds a [`PostToolUse` hook](https://code.claude.com/docs/en/hooks#posttooluse) to `.claude/settings.json`, so an agent learns of a broken rule as soon as it writes a record, not at its next `okf check` or in CI:

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "hooks": [
          {
            "command": "if [ -x \"$CLAUDE_PROJECT_DIR\"/node_modules/.bin/okf ]; then \"$CLAUDE_PROJECT_DIR\"/node_modules/.bin/okf hook; fi # okf init --claude-hook",
            "timeout": 30,
            "type": "command"
          }
        ],
        "matcher": "Edit|Write"
      }
    ]
  }
}
```

- **After each `Edit` or `Write`, Claude Code runs `okf hook`**, which reads the tool's JSON on stdin and checks the file it wrote, when that file is a Markdown file in a bundle that `okf check` reads.
  - It shows the agent each error and warning `okf check`'s rules find in that file, but the draft notice, since an agent writes every record as a draft.
    - After an edit to an `index.md`, it shows the index rules' findings on the records it lists.
  - A cited file whose history git can't read is shown apart, as something to tell you about, not to fix.
  - It prints nothing for any other file, for a file in another repository than the project's (a linked worktree of it counts as the project), or when there's nothing to fix.
  - It reads only that file's cited sources' history, so a check takes about a second.
- **It reports and never blocks**: the edit stays, and the findings reach the agent beside the tool's result.
  - It exits `1` only when it can't read its input or the bundles, such as a bundle folder that's missing, which Claude Code shows you as a hook error, and the agent goes on.
  - An `okf` config it can't read is left to `okf check`.
  - Run by hand in a terminal, it says it's for Claude Code and exits `1`, rather than waiting for input.
- **It runs the bin only once it's installed**, so a fresh clone doesn't show a hook error after every edit.
  - `okf init` says so when it isn't installed yet.
- **`okf init` finds the hook again by the `# okf init --claude-hook` comment** at the end of its command.
  - It refreshes that command in place, and leaves its matcher, its timeout and every other hook as they are.
  - A second okf hook, as merged settings can hold, is dropped.

The full reasoning is in [How okf hook checks a record after Claude Code edits it](docs/decisions/claude-hook.md).

### 📜 Spec

`okf spec` prints the [OKF spec](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) okf-tools follows, the v0.3 text at the commit it pins, from a copy the package ships, so an agent reads the exact text with no network call.

```sh
pnpm exec okf spec --section 7
```

- **`--section <id>` prints one section and its subsections**: a number, such as `7` or `5.2`, or an appendix letter, such as `A`.
  - `§7`, `7.` and `Appendix A` work too, so a reference copied from the spec works as it is.
  - A section the spec doesn't have exits `1` and lists the ones it does.
- **`--path` prints the copy's absolute path on disk**, inside the installed package, for a tool that reads files.
- **Without a flag it prints the whole spec**, byte for byte, so `okf spec > SPEC.md` writes the same file.
- **It reads nothing else and writes nothing**, and runs outside a repo too.
- **`okf guide` and the okf skills tell an agent to read the section** before it reasons about an OKF field, such as an actor in `verified`, and to cite it.

The full reasoning is in [How okf-tools ships the spec it follows](docs/decisions/vendored-spec.md).

## 🏷️ Writing tags

Write a record's `tags` as a block list, one tag per line:

```yaml
tags:
  - ai-models
  - claude-code
  - git
```

- **Prettier rewraps a long one-line list.**
  - At its default width of 80, `tags: [a, b, c, …]` past 80 characters becomes one bracket and one tag per line.
  - So a one-line list caps a record at about 7 short tags.
- **A block list holds at any length**, with no Prettier config in the bundle.
  - Adding a tag is a one-line diff.
- **Any valid layout still works**: okf-tools reads flow and block lists alike.

The full reasoning is in [How a record's tags are laid out](docs/decisions/tags-layout.md).

### 🎯 Choosing tags

- **Give each record 5 to 10 specific tags**: its topic and area, the tools it names, the problem it's about, and the words a searcher would type, synonyms included.
  - Reuse a tag `okf tags` lists before adding one.
  - Prefer specific tags: one on most records helps no search.
  - `okf guide` and the `okf-record` skill print the same tag rules.
  - The [`recommended-tags`](#-house-rules) preset makes `okf check` fail a record without 5 to 10 kebab-case tags; whether they're the right ones is yours to judge.
- **A change to `tags` alone keeps `generated` and `status`**, so retagging a signed-off record leaves it signed off.
  - Tags help a reader find a record; they don't change what it says.
  - Any other change in the same edit, `title` and `description` included, is re-stamped with `okf touch` as usual, apart from a reorder of `sources` or of the top-level keys, or a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from, or a `sources` entry added, or repointed in its `resource` and `title`, that follows a split which only moved declarations, to the modules that took them, or a trivial edit (formatting, whitespace, or link repair).
- **`okf-record` audits a bundle's tags** when asked:
  - it finds records outside 5 to 10 tags, from the [`tags-count`](#-house-rules) house rule when it's on;
  - it proposes each fuller list in one table, and writes only the ones the person approves;
  - it never signs a record off.

The re-stamp rule's reasoning is in [How okf new and okf touch stamp generated](docs/decisions/new-and-touch.md).

### 🔢 Listing tags

```sh
pnpm okf tags
```

- **`okf tags` prints every tag in the bundles with how many records carry it**, one per line, sorted by name, such as `[okf] cli (8)`.
- **It reads each record's frontmatter**, so it finds a block list, a one-line flow list, and a flow list Prettier wrapped alike, which `grep '^tags:'` doesn't, and a single value as one tag, never split at commas, as OKF reads it.

- **It writes nothing**, and exits `0` whatever it finds.
- **A file it can't read as a record** is listed under Skipped, with why, and its tags aren't counted.
- **`--format json`** prints one JSON document to stdout, with no `[okf]` prefix:

  ```json
  {
    "schemaVersion": 1,
    "skipped": [],
    "tags": [{ "count": 8, "name": "cli" }]
  }
  ```

  - The shape is public API, typed as `TagsReport`: a change to it bumps `schemaVersion`, and ships as a breaking change.

| Flag                | Does                                                             |
| ------------------- | ---------------------------------------------------------------- |
| `--bundle <dir>`    | A bundle to scan, relative to where you run it; repeat for more. |
| `--format <format>` | `text`, the default, or `json`.                                  |
| `--help`, `-h`      | Print the usage.                                                 |

## 📚 Library

The frontmatter functions are exported too, for tools of your own:

```ts
import {
  findEditProblem,
  findFrontmatterProblem,
  findSignOffProblem,
  getRecordState,
  readRecordSummary,
  signOffRecord,
  verifyRecord,
} from "@jjloneman/okf-tools";
```

- **`signOffRecord` is the sign-off `okf verify` makes**: `verifyRecord`'s edits, then the reason a re-stamp gave, `x-okf-restamp-reason`, taken out.
  - `verifyRecord` edits only `status` and `verified`, leaving the reason in place, so call `signOffRecord` to sign a record off.
  - `findSignOffProblem` says why it would refuse a record.
- **`verifyRecord` takes an optional `style`**, one of `ENTRY_STYLES` (`match`, `inline`, `block`), as `okf.style` describes, `match` when not given.
- **`verifyRecord` and `touchRecord` take the `at` as RFC 3339's `date-time`:** a date, `T`, a time with seconds and an optional fraction, and `Z` or an offset, such as `2026-10-02T13:30:00Z` or `2026-10-02T15:30:00+02:00`.
  - It refuses any other, so every sign-off it writes can be dated.
- **A refusal has a `kind` to switch on**, one of `REFUSAL_KINDS` (`invalidParams`, `invalidYaml`, `noFrontmatter`, `unsupportedLayout`), beside its `reason` in words.
  - `invalidParams` also covers an `at` before the record's `generated.at`, since that sign-off would never be current.
- **`readRecordSummary` reads what it can even of frontmatter that isn't valid YAML.**
  - `findFrontmatterProblem` says when it isn't, or when a block is almost right.
  - `findEditProblem` says why `verifyRecord` would refuse a record.
- **A summary's `status` is a status OKF defines, or `undefined`.**
  - `writtenStatus` is the status as written, `undefined` when there's none (or it's empty or null).
- **`getRecordState` needs only a summary's `generatedAt` and `verifiedAt` (`RecordTimes`)**, and never reads the clock: a `generated.at` ahead of it is judged like any other.
- **`getTrustTier` calculates a record's tier**, one of `TRUST_TIERS` (`unverified`, `machine-confirmed`, `human-reviewed`), from a summary's `generatedAt` and `verifications` (`TrustTimes`), every `verified` event with a `by` and an `at`.
  - It counts every current event, history included, to the millisecond, and never reads the clock, as OKF v0.3 §5.3 says.

- **A summary's `staleAfter` is the record's `stale_after` as written, or `undefined`.**
  - Its `description` is the record's `description`, and its `tags` the record's tags, each once, whatever the list's layout.
- **`PartsReport`**, with `ListedPart`, `PartReading` and `PartState`, types what `okf init --list --format json` prints.
- **`StatusReport`**, with `StatusRecord`, `StatusGroup`, `StatusSkipped`, and `StatusState`, types what `okf status --format json` prints.
- **`TagsReport`**, with `TagCount` and `TagsSkipped`, types what `okf tags --format json` prints.

- **`run` is the CLI itself**, for calling it in-process.
  - It never throws and resolves to the exit code.
  - Its `program` is `okf` or `okf-verify`, which takes the command as the first argument or not, and runs as `okf-verify` when left out.

## 🛠️ Development

- **Developing needs Node 26 and pnpm**, for the shared tooling from [jj-kit](https://github.com/jjloneman/jj-kit).
- **The published package still runs on Node 22 or later.**

| Script                   | Does                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `pnpm check`             | Lint with fixes, format, write the badges, check `AGENTS.md`'s size, typecheck, then `okf:check`. |
| `pnpm badges`            | Write the badges above, between the markers.                                                      |
| `pnpm agents:size`       | Check that `AGENTS.md` is under 24 KiB.                                                           |
| `pnpm test`              | Run the tests.                                                                                    |
| `pnpm test:coverage`     | Run them with the 100% coverage gate.                                                             |
| `pnpm lint:package`      | Build, then run publint and Are the Types Wrong.                                                  |
| `pnpm okf <command>`     | Run `okf` from source.                                                                            |
| `pnpm okf:check`         | Run `okf check --strict` on both bundles, as CI does.                                             |
| `pnpm okf:verify`        | Run the CLI from source.                                                                          |
| `pnpm changeset`         | Add a changeset for the next release.                                                             |
| `pnpm changeset --empty` | Add an empty changeset, for a PR that releases nothing.                                           |

- **`pnpm install` sets this clone up:** its `prepare` script
  - points `core.hooksPath` at `.githooks/`, for the clone, and for the worktree it runs in where worktrees keep git settings of their own, so each worktree runs its own hooks;
  - and runs `okf init --git-config-only` from source, so git merges both bundles' records with the merge driver.

- **This repo dogfoods the tool**, each of its bundles signed off with `pnpm okf:verify`:
  - its design decisions are an OKF bundle in [docs/decisions/](docs/decisions/index.md);
  - what it knows of other OKF tools is a second, in [docs/references/](docs/references/index.md).

See [AGENTS.md](AGENTS.md) for the conventions.

## 🔐 Security

- **Report a vulnerability privately**, through GitHub's private vulnerability reporting, as [SECURITY.md](SECURITY.md) says, never with its details in a public issue.
- [SECURITY.md](SECURITY.md) also says what's covered, which versions are supported, and when to expect a reply.

## 📄 License

- **okf-tools is [MIT](LICENSE).**
- **The OKF spec's copy in [spec/](spec/README.md)**, which the package ships for `okf spec`, is the OKF project's, under the [Apache License 2.0](spec/LICENSE.md), unchanged.
