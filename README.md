# okf-tools

[![CI status on main](https://img.shields.io/github/actions/workflow/status/jjloneman/okf-tools/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/jjloneman/okf-tools/actions/workflows/ci.yml?query=branch%3Amain)
[![Test coverage, enforced at 100%](https://img.shields.io/badge/coverage-100%25-brightgreen?logo=vitest&logoColor=white)](https://github.com/jjloneman/okf-tools/actions/workflows/ci.yml?query=branch%3Amain)
[![OpenSSF Scorecard](https://img.shields.io/ossf-scorecard/github.com/jjloneman/okf-tools?label=OpenSSF%20Scorecard)](https://scorecard.dev/viewer/?uri=github.com/jjloneman/okf-tools)
[![npm version](https://img.shields.io/npm/v/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![npm downloads per month](https://img.shields.io/npm/dm/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![Last published](https://img.shields.io/npm/last-update/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![Unpacked size](https://img.shields.io/npm/unpacked-size/@jjloneman/okf-tools?logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![Provenance signed](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fregistry.npmjs.org%2F%40jjloneman%2Fokf-tools%2Flatest&search=%22predicateType%22%3A%22https%3A%2F%2Fslsa%5C.dev%2Fprovenance%2Fv%5B0-9%5D%2B%22&replace=signed&label=provenance&color=brightgreen&logo=npm&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![Types bundled](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fregistry.npmjs.org%2F%40jjloneman%2Fokf-tools%2Flatest&search=%22types%22%3A%22%5B%5E%22%5D%2B%5C.d%5C.%5Bcm%5D%3Fts%22&replace=bundled&label=types&logo=typescript&logoColor=white)](https://www.npmjs.com/package/@jjloneman/okf-tools)
[![License](https://img.shields.io/npm/l/@jjloneman/okf-tools?logo=opensourceinitiative&logoColor=white)](https://github.com/jjloneman/okf-tools/blob/main/LICENSE)
[![Node.js engine range](https://img.shields.io/node/v/@jjloneman/okf-tools?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![OKF version okf-tools follows](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fspec%2Fupstream.json&search=%22version%22%3A%20%22%28%5B%5E%22%5D%2A%29%22&replace=v%241&label=%F0%9F%93%9A%20OKF)](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md)
[![Design decisions in OKF](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fdocs%2Fdecisions%2Findex.md&search=okf_version%3A%20%22%28.%2A%29%22&replace=v%241&label=%F0%9F%93%9A%20decisions)](https://github.com/jjloneman/okf-tools/blob/main/docs/decisions/index.md)
[![pnpm version okf-tools uses](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fpackage.json&search=%22packageManager%22%3A%20%22pnpm%40%28%5B0-9%5D%2B%5C.%5B0-9%5D%2B%5C.%5B0-9%5D%2B%29&replace=%241&label=pnpm&color=F69220&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![TypeScript version okf-tools uses](https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjjloneman%2Fokf-tools%2Fmain%2Fpackage.json&search=%22typescript%22%3A%20%22%28%5B0-9%5D%2B%5C.%5B0-9%5D%2B%5C.%5B0-9%5D%2B%29%22&replace=%241&label=TypeScript&color=3178C6&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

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
  - `okf migrate` moves a v0.1 or v0.2 bundle to v0.3.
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
- [🩺 Check](#-check)
  - [🤖 In GitHub Actions](#-in-github-actions)
  - [✍️ Signing off from GitHub](#️-signing-off-from-github)
  - [📏 Rules](#-rules)
  - [🔏 Trust rules](#-trust-rules)
  - [🏠 House rules](#-house-rules)
  - [🧹 Fixes](#-fixes)
- [🧭 Agents](#-agents)
  - [🧩 Skills](#-skills)
  - [🪝 Claude Code hook](#-claude-code-hook)
- [🏷️ Writing tags](#️-writing-tags)
  - [🎯 Choosing tags](#-choosing-tags)
  - [🔢 Listing tags](#-listing-tags)
- [📚 Library](#-library)
- [🛠️ Development](#️-development)
- [📄 License](#-license)

## 🎯 Why

- **An agent can draft OKF records, but whether a record is settled is the owner's call.**
  - OKF v0.2 reads a record with no `status` as `stable`, so a repo that keeps drafts apart writes `status: draft` on everything an agent produces.
  - The owner moves a record to `stable` once they've reviewed it.
- **`okf verify` makes that sign-off one step:**
  - **It sets `status: draft` to `stable`.** Any other status is left alone.
  - **It adds or renews the signer's `verified` entry** with the current UTC time.
    - A new entry is written in the record's own style (see [Install](#-install)).
  - **It takes out `x-okf-restamp-reason`**, the reason `okf touch --reason` gave for a re-stamp, with its whole line.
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
    - empty or null (`~`, `null`);
    - one `{ by, at }` entry, inline, or a block mapping when it's the signer's;
    - an inline list on one line;
    - or a `-` list.
  - **Every entry's `by`, and the signer's own `at`:** one value on one line, quoted or not, empty (`at:`), or absent.
    - A bare key with no colon, `{ by: x, at }`, is refused.

- **It refuses:**
  - an anchor, alias, or tag on any of these;
  - a value spread over several lines;
  - a quoted or `?` key for `status` or `verified`;
  - a `verified` holding a single value;
  - and someone else's entry written as a block mapping when it's the whole `verified` value (in a `-` list it's fine).
- **It also refuses, anywhere in the frontmatter:**
  - a carriage return that doesn't end a line;
  - an alias whose anchor isn't set before it;
  - an anchor set a second time;
  - and two keys that mean the same.
- **A record it would refuse is reported when the records are listed**, so it never stops the others from being written.
- **Every other field may take any form YAML allows**, and comments are fine anywhere.

## 📦 Install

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

- **`okf.bundles`** lists the bundle directories, relative to the repo root.
  - Records are the `.md` files at any depth inside each, other than `index.md` and `log.md` at every level, which [OKF reserves](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#31-reserved-filenames).
  - A bundle inside another counts each record once.
  - A folder git ignores or that holds only ignored files, `.git`, a folder holding another clone, and a symlink to a folder are never read.
- **`okf.verifiedBy`** is the OKF actor each `verified` entry names.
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
  - Every one is off until named.
- **`okf.signers`** (optional) maps each GitHub login that may sign records off from GitHub to the actor its `verified` entries name, such as `{ "jjloneman": "human:jjloneman" }` (see [Signing off from GitHub](#️-signing-off-from-github)).
  - Unset, no one can.
- **`okf.style`** is how a new `verified` entry is laid out, and is optional:
  - `match`, the default, writes it as the record writes `generated`: a block when `generated` is a block mapping, else inline;
  - `inline` always writes `{ by, at }` on one line;
  - `block` always writes `by` and `at` on lines of their own.

- **`okf init --bundle docs/decisions --by human:jjloneman` writes `okf.bundles` and `okf.verifiedBy` for you** (see [Setting up](#-setting-up)).
  - Both can be given on the command line instead (`--bundle`, `--by`); there is no default for either.
  - `okf.drafts`, `okf.exclude`, `okf.rules`, `okf.signers` and `okf.style` have no flag.
  - `okf.exclude` applies to `--bundle` too.

- **A block entry goes in a `-` list, even when it's the only one**, since a bare block mapping can't take a second signer's entry (see the layouts above):

```yaml
verified:
  - by: human:jjloneman
    at: 2026-10-02T13:30:00Z
```

- **An inline list keeps inline entries**, whatever the style, since it can't hold a block one.
- **The new `at` is quoted as `generated.at` is**, else as the first other entry's `at`, so a record that quotes its timestamps keeps quoting them.
- **An existing entry keeps its layout**; only its `at` changes.

- **Node 22 or later, and git, are required.**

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
  - `okf migrate --help`, the ones in [Migrate](#-migrate).
- **`okf --version` prints the installed version and the OKF version it follows**, such as `okf-tools 0.1.0 (OKF v0.3)`.
- **`okf guide` prints the guidance for agents** (see [Agents](#-agents)).
- **`okf` with no command, or one it doesn't know, prints the command list** and exits `1`.
- **Options follow the command:** `okf verify --yes --changed`, not `okf --yes verify --changed`.
- **`okf-verify <args>` runs as `okf verify <args>` does**, with the same exit codes.

### 🧰 Setting up

```sh
# Write the config, the agent block, the skills, and the merge driver's setup
pnpm exec okf init --bundle docs/decisions --by human:jjloneman

# Refresh them after an upgrade; the config is kept
pnpm exec okf init

# Also check each record right after Claude Code edits it
pnpm exec okf init --claude-hook

# In every other clone: turn the merge driver on, writing no file
pnpm exec okf init --git-config-only

# In CI: fail when a file it writes is missing or out of date
pnpm exec okf init --check --no-git-config
```

- **It writes the `okf` block of `package.json`.**
  - `--bundle` replaces `okf.bundles`, relative to where you run it, and stored from the repo root.
  - `--by` sets `okf.verifiedBy`.
  - Every other key, and the rest of the file, is kept.
  - The bundles must already exist: it doesn't create folders or records.
  - With no `--bundle`, the configured bundles are kept, and it fails when there are none.
  - An actor is optional, since `okf verify --by` can name one instead.
- **It writes the agent rules to `AGENTS.md`**, between `<!-- okf:start -->` and `<!-- okf:end -->` lines, creating the file when there's none (see [Agents](#-agents) for the text).
  - A file with no block gets it at the end.
  - A file with one gets it refreshed in place.
  - Nothing outside the markers changes.
  - `--copilot` writes it to `.github/copilot-instructions.md` too.
    - A file that already holds the block is always refreshed.
  - A marker missing its pair, repeated, or out of order is refused, and nothing is written.
- **It writes the okf skills to `.claude/skills/<name>/SKILL.md`** (see [Skills](#-skills)), whole, rewriting a skill an earlier `okf init` wrote.
  - A `SKILL.md` there that it didn't write is refused, and nothing is written.
- **It writes `.gitattributes` lines that hand each bundle's records to [the merge driver](#-merge-driver)**, `<bundle>/**/*.md merge=okf`, between `# okf:start` and `# okf:end` lines, as it writes the agent block.
  - Every Markdown file in the bundle is named, at any depth, its `index.md` included, which the driver merges as git would.
  - A line outside the markers that sets `merge` for the same pattern, or for `<bundle>/*.md`, to anything but `merge=okf` is refused, and nothing is written.
    - Someone chose that driver.
  - A bundle path is escaped and quoted as git reads it, so a wildcard, a quote, a space or a leading `!` in it matches itself.
- **With `--claude-hook`, it adds [`okf hook`](#-claude-code-hook) to `.claude/settings.json`**, so Claude Code shows the agent what `okf check` finds in a record right after it edits one.
  - It's off by default, since the settings file is shared by everyone who runs Claude Code in the repo.
  - Settings that already hold the hook are always refreshed, and every other setting and hook is kept.
- **It sets `merge.okf.name` and `merge.okf.driver` in the clone's git config**, after the files, since git never reads them from the repo.
  - The driver runs `node_modules/.bin/okf`, or, when the `okf` running is a file in the repo outside `node_modules`, as in okf-tools' own clone, `node <that file>`.
  - It first runs that command with `--version`.
    - When that fails, such as before an install or with no `node` on `PATH`, it runs `git merge-file` instead.
    - So the record gets git's own markers rather than the current side with none.
  - The driver is set before the name, since git refuses to merge at all when a clone has the name and no driver.
  - git runs a merge driver from the top of the working tree, so the relative path works in a linked worktree too.
  - `--no-git-config` leaves the git config alone, as in CI or a read-only clone.
  - `--git-config-only` sets only it, writing no file, as in a `prepare` script.
- **`--check` writes nothing.**
  - It exits `1` when:
    - a block, a skill, the `.gitattributes` lines, or under `--claude-hook` the hook, are missing or out of date;
    - a block's markers are malformed;
    - a skill there isn't its own;
    - or the clone's git config is unset or differs.
  - `--no-git-config` skips the git config, as a CI clone never has it, and `--git-config-only` checks only it.
- **It never commits:** review what it wrote, then commit it.
- Exit codes: `0` worked or up to date, `1` failed or out of date.

### 🖐️ Interactive

```sh
pnpm okf:verify
```

- **Lists the records changed on the branch** (against the remote's default branch, or `main`) plus uncommitted ones, with a choice to widen to every record.
- **You pick records**, review what changed in each since your last sign-off (see [Diff](#-diff)), review the files and commit message, and confirm.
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
- **"Where you run it" is the folder you call `pnpm` from**, when that's in the package's repo.
  - With `pnpm --dir <package>` or `npm --prefix <package>` from another repo or no repo, paths resolve from the package root instead.
- **A record whose `generated.at` is ahead of the clock, as a wrong time zone writes it, fails the run** until its time is fixed.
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

- **It takes out every `verified` entry of the signer's**, `okf.verifiedBy` or `--by`, and sets a `stable` record back to `status: draft`, unless another signer's sign-off is still current.
  - Any other status stays as it is.
  - Another signer's entry is never touched.
  - The whole `verified` field goes when every entry in it was the signer's.
- **A record with no entry of the signer's is reported and left alone**, and exit code `2` says there was nothing to revoke.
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
- **A record moved with no change is followed back to its sign-off at its old path**, as `okf check` follows it.
  - That's a move with `git mv`, or with `okf mv` when the move changes none of its text.
  - The diff runs from that path, so an edit made before the move still shows.
  - A move with a change, or one in a merge, isn't followed, so the commit that moved it counts as the sign-off, and the diff starts there.
  - Nor is an uncommitted `git mv` with an edit on top, so it prints the whole record.
  - When git can't pair the old path with the new one, such as when it tracks another file at the old path, it says so and prints the whole record.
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
  - **Stale:** signed off and unchanged, but past its [`stale_after`](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md#55-lifecycle-stale_after), the instant OKF says it goes stale;
  - **Settled:** signed off, unchanged, and not stale.
- **The signer is `okf.verifiedBy`**, or `--by`, as for `okf verify`: another actor's sign-off doesn't count.
- **It writes nothing**, and exits `0` whatever it finds: it reports, it doesn't judge.
  - Only a usage error, a config it can't use, a named path that isn't a record, or a bundle it can't list exits `1`.
- **It reports a record `okf verify` would refuse to edit**, such as one in a layout the edits don't take, or one generated ahead of the clock, since reading it is enough.
- **A file it can't read as a record** is listed under Skipped, with why: one that can't be read, is reached through a symlink, has a near-miss frontmatter block, or isn't valid YAML.

| Flag                | Does                                                             |
| ------------------- | ---------------------------------------------------------------- |
| `<record>...`       | List only these records, relative to where you run it.           |
| `--bundle <dir>`    | A bundle to scan, relative to where you run it; repeat for more. |
| `--by <actor>`      | Whose sign-off counts, overriding `okf.verifiedBy`.              |
| `--changed`         | Only records changed since their sign-off.                       |
| `--draft`           | Only records with `status: draft`, changed or not.               |
| `--stale`           | Only records past their `stale_after`, in any group.             |
| `--format <format>` | `text`, the default, or `json`.                                  |
| `--help`, `-h`      | Print the usage.                                                 |

- **Filters add up:** `--changed --stale` lists the records that match either.
- **`okf status --changed` is not `okf verify --changed`:** status means changed since the sign-off, and verify means changed on the branch.

### 🧾 JSON

- **`okf status --format json` prints one JSON document to stdout**, with no `[okf]` prefix, for a program or an agent to read:

```json
{
  "records": [
    {
      "generatedAt": "2026-10-05T09:00:00Z",
      "group": "changed",
      "isStale": false,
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
  "schemaVersion": 1,
  "skipped": [{ "path": "docs/decisions/broken.md", "reason": "…" }],
  "verifiedBy": "human:jjloneman"
}
```

- **`records`** holds the records listed, after any filters, in the order the bundles list them.
  - `path` is from the repo root.
- **`group`** is one of `changed`, `draft`, `unverified` (never signed off), `stale`, or `settled`.
- **`state`** is where the record stands with the signer's sign-off: `changed`, `unverified`, or `verified`, as `getRecordState` judges it, except that a `verified.at` ahead of the clock counts as `changed`, as it does for `okf verify`.
- **`isStale`** is whether the record is past its `staleAfter`, whatever its group.
- **`tier`** is the record's trust tier as OKF v0.3 names and calculates it, so a tool that reads v0.3's tiers needn't translate:
  - it counts each actor's latest `verified` event, not only the signer's, when it's at or after `generated.at`, compared to the second;
  - `human-reviewed` when one of them is from a `human:` actor;
  - `machine-confirmed` when they're all from other actors, `team:` included;
  - `unverified` when there are none;
  - an event ahead of the clock doesn't count, a missing or unreadable `generated.at` lets every other event count, and otherwise one whose `at` can't be read doesn't, as `state` judges them.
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
  - The link's target, and anything else indented under the line, are kept.
- **Each run of record lines is sorted by title, ignoring case**, so a grouped index keeps each record under the heading it's already in.
- **A record no line lists is added** to the first run, or under the first heading when the index has none.
  - The index that lists a record is the nearest `index.md` the bundle holds in its folder or a folder above it, inside the bundle.
    - One git would track that `okf.exclude` and a dot-folder don't leave out, the same index `okf check`'s index rules judge.
  - A record in a dot-folder, or one `okf.exclude` leaves out, has no index.
  - A record another list line already links to, nested, numbered, or in another case, isn't added again.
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

# Re-stamp a record whose text still holds, saying why
pnpm okf touch docs/decisions/caching.md --by claude-code/2.1.316 --draft \
  --reason "checked against the new cache API, and nothing it says changed"
```

- **`generated.at` says when a record last changed.**
  - So a time typed by hand, or forgotten, makes a signed-off record look changed, or an edited one look signed off.
- **Both commands take it from the clock instead**, and neither has a flag for it.

- **`okf new` writes only the frontmatter**: `type`, then `title`, `description`, and `tags` when given, `status: draft`, and `generated: { by, at }`.
  - You write the body.
  - Tags are written as a block list, sorted, each once.
  - The path must be a record's in a bundle, in a folder that exists, with nothing there yet, not even a symlink.
  - It then syncs the `index.md` that lists the record, as `okf index` does (see [Index](#️-index)).
  - With no index in its folder or above, it writes the record alone.
  - It writes nothing when that index can't be synced, and removes the record again if writing the index fails.
- **`okf touch` re-stamps `generated`**: `by` from `--by` and `at` from the clock.
  - It adds either, or `generated` itself after `status`, when it's missing.
  - With `--draft`, a `stable` record goes back to `status: draft`; any other status is kept.
  - With `--reason "<why>"`, it writes `x-okf-restamp-reason: <why>` at the end of the frontmatter, where the `key-order` rule never flags it, in place of any.
    - `okf check` quotes it in the draft's `T001`, for a re-stamp whose text didn't change, which no cited source explains, or any other.
  - Without `--reason`, it takes out any reason an earlier re-stamp wrote, since a reason explains only the stamp it came with.
    - `okf verify` takes it out on sign-off.
  - It edits in place, as `okf verify` does, keeping every other byte.
    - It refuses a record whose frontmatter it can't edit safely, such as a `generated` that isn't a mapping.
  - It writes nothing when any record refuses.
- **Neither adds or changes `verified`, and neither commits.**
- **With `--dry-run`, each prints what it would write as a diff, and writes nothing**, after the same checks, so it fails where a real run would.
  - `okf new` prints the record as a new file, and its index's edit.
- **`--by` must be an actor**, such as `claude-code/2.1.316`.
  - It names who wrote the record, not who signs it off.
- Exit codes: `0` worked, `1` failed.

| Flag                   | Does                                                                   |
| ---------------------- | ---------------------------------------------------------------------- |
| `--by <producer>`      | Who wrote or edited the record. Required.                              |
| `--type <type>`        | `okf new`: the record's `type`. Required.                              |
| `--title <title>`      | `okf new`: its `title`.                                                |
| `--description <text>` | `okf new`: its `description`.                                          |
| `--tag <tag>`          | `okf new`: a tag; repeat for more.                                     |
| `--draft`              | `okf touch`: set a `stable` record back to `status: draft`.            |
| `--reason <why>`       | `okf touch`: say why, in one line, as `x-okf-restamp-reason`.          |
| `--dry-run`            | Print what it would write as a diff, and write nothing.                |
| `--bundle <dir>`       | A bundle the records are in, relative to where you run it; repeatable. |
| `--help`, `-h`         | Print the usage.                                                       |

## 🪦 Deprecate

```sh
# Retire a record that another replaces, keeping it for links and history
pnpm okf deprecate docs/decisions/caching.md --by claude-code/2.1.316 \
  --superseded-by docs/decisions/cache-layers.md
```

- **OKF v0.3 retires a record by keeping the file with `status: deprecated`**, and names the record that replaces it, if any, in `superseded_by`.
  - So links and stored paths to the old one still lead somewhere.

- **It sets `status: deprecated`**, whatever the status was, adding `status` at the end of the frontmatter when there's none.
- **`--superseded-by <record>` sets `superseded_by`** to the record that replaces it, written from the bundle root with a leading `/`, which v0.3 reads the same from any folder in the bundle.
  - The replacement must be a record in the same bundle as every record it replaces, and not one of them.
  - Without it, any `superseded_by` is left as it is.
- **It re-stamps `generated`** as `okf touch` does, since a deprecation changes what the record means to its readers:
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
| `--by <producer>`          | Who deprecated the record, an actor. Required.                         |
| `--superseded-by <record>` | The record that replaces it, in the same bundle.                       |
| `--dry-run`                | Print each edit as a diff, and write nothing.                          |
| `--bundle <dir>`           | A bundle the records are in, relative to where you run it; repeatable. |
| `--help`, `-h`             | Print the usage.                                                       |

## 🧳 Move

```sh
# Rename a record, or move it to another folder of its bundle
pnpm okf mv docs/decisions/caching.md docs/decisions/cache/layers.md \
  --by claude-code/2.1.316 --draft
```

- **Renaming a record by hand breaks every relative link to it**, its line in its `index.md`, and any `superseded_by` naming it.
- **`okf mv` moves it and fixes all of them in one step.**

- **It moves the record with `git mv`** when git tracks it, or a plain rename when it doesn't, within its own bundle.
  - `<to>` may be a folder, which keeps the record's file name.
  - The folder must already exist, as for `okf new`.
- **It rewrites every link to the record** in every Markdown file in the bundles: inline links, images, link reference definitions, and path fields such as `superseded_by` and `sources`.
  - A link from the bundle root, with a leading `/`, stays one; a relative one stays relative, keeping any `#fragment`.
  - When the record changes folders, its own relative links and `sources` are rewritten to name the same files from its new folder.
  - Links in code are left alone.
- **It syncs the index line**: the index that listed the record drops its line and the one that now lists it adds one, as `okf index` would.
- **It lists the links to the record from outside the bundles**, such as in a README, by file and line, for you to fix.
- **It re-stamps `generated` on each record whose text it changes**, as `okf touch` does, the moved record included, since a rewritten link changes the body under a sign-off.
  - `--draft` sets a `stable` one back to draft.
  - A record it only moves keeps its stamp, since a move changes how it's found, not what it says.
- **It refuses**, writing nothing:
  - a destination that exists, or that `okf new` wouldn't write, such as `index.md`, an excluded path, or a missing folder;
  - one outside the record's bundle, or that differs from it only in case;
  - a bundle declared before OKF v0.3, where a bare link may name a file from the bundle root: run `okf migrate` first;
  - a file whose rewrite it can't make safely, such as a path field in a block scalar or frontmatter with a YAML anchor.
- **It never adds or changes `verified`, and never commits.**
  - When a write fails, it writes the files back and moves the record back.
- With `--dry-run`, it prints each edit as a diff, and writes nothing.
- Exit codes: `0` worked, `1` failed.

| Flag              | Does                                                                 |
| ----------------- | -------------------------------------------------------------------- |
| `--by <producer>` | Who moved the record, an actor. Required.                            |
| `--draft`         | Set each `stable` record it rewrites back to `status: draft`.        |
| `--dry-run`       | Print each edit as a diff, and write nothing.                        |
| `--bundle <dir>`  | A bundle the record is in, relative to where you run it; repeatable. |
| `--help`, `-h`    | Print the usage.                                                     |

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
  - It keeps a clean merge as git made it, unless it differs from either side beyond the stamps, under a sign-off that still reads as current.
    - Then no one signed off the merged text, so it re-stamps it, as below, or stops the merge when it can't.
  - The repo's `merge.conflictStyle` shapes the markers, as it does for git.
- **On a conflict, it merges again with each side's stamps masked**: `verified`, `generated`, `x-okf-restamp-reason`, and a `draft` or `stable` `status`.
  - Each run of them on adjacent lines is masked as one line.
    - So a sign-off's `verified` on one side and a re-stamp's reason on the other, both added after `generated`, don't conflict either.
- **When only the stamps conflicted**, it keeps the current side's stamps.
  - It adds each stamp field only the other side has, unless one side took out a field the common ancestor had.
  - Then it re-stamps the record as `okf touch --draft --reason` would:
    - `generated.by` is `okf-tools/<version>`;
    - `generated.at` the clock;
    - a `stable` record goes back to `status: draft`;
    - `x-okf-restamp-reason` says a merge combined two versions, which `okf check` quotes.
  - Neither side signed off the merged text, so it shows as changed until it's signed off again.
- **Anything else gets git's own merge, markers and all**, and stops the merge:
  - a conflict in the body or any other field;
  - a file with no frontmatter or that isn't UTF-8 text;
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
- Exit codes: `0` merged cleanly, `1` left conflict markers, or a merge it couldn't re-stamp, or couldn't merge, which git reads as a conflict.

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

- **It migrates a bundle that declares `okf_version` 0.1 or 0.2, or none**, which it reads as 0.2.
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
  - a v0.1 `timestamp` or `# Citations` list, which v0.3 no longer reads.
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
- **It writes nothing unless `--fix`** (see [Fixes](#-fixes)).

```text
[okf] docs/decisions/log.md:5: error E005 log-date-heading: a log.md date heading must be YYYY-MM-DD (§9); found "May 1"
[okf] 12 files checked: 1 error, 0 warnings, 0 info.
```

- **Each finding names its file, line, severity, code, and rule.**
  - The codes and severities are those of upstream's own checker, `validate.py` in the spec repo's `okf-generate` skill, so both tools report a finding the same way.
- **An `error` breaks the bundle's conformance**, as §11.1 defines it:
  - frontmatter that doesn't parse as a YAML mapping;
  - an `index.md` or `log.md` that breaks §8 or §9.
- **A `warning` is a value the spec's other sections advise against**, such as a timestamp without an offset or an unknown `status`.
  - The bundle still conforms.
- **`info` needs no fix**, such as a record past its `stale_after`, and never fails the run.
- **The trust rules judge each record's sign-off**, which no general OKF checker does (see [Trust rules](#-trust-rules)), and the house rules a repo turns on check conventions the spec leaves open (see [House rules](#-house-rules)).
  - A sign-off is current as OKF v0.3 counts one: at or after `generated.at`, to the whole second, and not ahead of the clock.
- **A record whose body changed since the base branch under a sign-off from before the change that still counts is an error** (`T006`), as when `generated.at` wasn't re-stamped.
  - The base is where the branch left `origin/HEAD`, else `origin/main`, else `main`, as for `okf verify --changed`; with none, uncommitted changes are compared with `HEAD`.
  - In CI, fetch the base branch, such as with `actions/checkout`'s `fetch-depth: 0`: a shallow checkout has no base, so the gate sees no change.
  - A sign-off made on the branch, after the change, covers it.
- **A record whose `sources` cite a file in the repo warns when the file changed in a commit outside the history of the record's re-stamps and sign-offs** (`T007`), and fails when it no longer exists (`T008`).
  - A `resource` counts when it resolves by §6's rules to a path in the repo, in the bundle or not, such as `../../src/check.ts` for code the record describes.
    - A URL and a scope descriptor are skipped.
  - A change is a commit to the file that isn't in the history of a commit that re-stamped or signed off the record, changing its `generated` or adding or renewing a `verified` entry, or uncommitted changes to it.
    - So a rebase that re-dates a branch's commits doesn't warn, and a branch merged after the record's re-stamp does.
    - A commit that re-stamped the record too doesn't count, so a pull request that updates both passes.
  - An edit to the record that does neither, such as to `tags` alone, an `okf format`, or a sign-off taken out with `okf verify --revoke`, doesn't count as having seen the file, and neither does a merge that only took one side's re-stamp.
    - A commit that added the record counts, unless git renamed it there with no change.
    - A record moved whole with `git mv`, committed or not, is read across the move, so the move is neither a re-stamp nor a change, and a source change from before it still warns.
    - A move with any change counts as the commit that added the record.
  - While the record's own `generated` differs from `HEAD`'s, or its `verified` holds an entry `HEAD`'s doesn't, both readable, as an uncommitted re-stamp from `okf touch` leaves it, uncommitted changes to the file don't count, and a commit counts only when it's also later than both `generated.at` and the latest sign-off.
    - A record no commit re-stamped or signed off, such as one not committed yet, is judged by that time alone.
    - An uncommitted edit that does neither, such as an `okf format` fix, is judged as its commit will be.
  - A JavaScript or TypeScript file (`.ts`, `.mts`, `.cts`, `.js`, `.mjs` or `.cjs`) that those commits changed only in its layout and where its named imports come from doesn't count, so moving or renaming a module, or reformatting it, doesn't warn.
    - Layout is indentation, spaces, blank lines and trailing whitespace.
    - A line break added or removed between two tokens, and whitespace in a string, a template literal or a regex, still count, and so does merging `import type { A }` into `import { type A, b }` from the same module only when it changes which modules load or their order.
    - A name added, removed, bound to another name, or changed between a type and a value still counts, and so do imports that run in another order, a name moved to a module that isn't the old one moved whole, as a split of a module makes, an import moved into the code, a side-effect import, an `export … from` re-export, a dynamic `import()`, uncommitted changes, and a file that can't be parsed.
  - A file git renamed with no change, from a path the record cited at its newest re-stamp or sign-off, doesn't count either.
    - `T008` on the old path names the new one.
    - `okf format` cites it there, in the entry's `resource` and wherever its `title` names the old path, keeping `generated` and `status`, so a signed-off record stays signed off.
  - A JavaScript or TypeScript module moved and committed with no change but its layout and where its imports come from, such as one moved a folder deeper with its relative imports rewritten to name the same files, is followed the same way, and `T008` says it was moved.
    - git pairs it with the old path by similarity.
    - It must be the old module with its named imports taken out, every import naming the same file, and no uncommitted changes to either path but a `git mv` of the new one.
  - A rename with any other change still counts, and so does a move git hasn't been told of with `git mv` or `git add`, whose new path is untracked, and any rename in a history with a merge, where the newest re-stamp isn't the only one the record was written against.
    - So does a rename that uncommitted changes touch after a commit touched it, even where the content ends up the same, such as a rename committed and then only its new path's mode changed, since okf check reads the working tree once, against `HEAD`, rather than once for each re-stamp.
  - It works at file level, so it stays a warning: whether the prose still holds is the reviewer's call.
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
  - A finding that names cited sources, as `T001` can, lists them in `sources`, each with its `path` from the repo root and its `resource` as written.
    - `schemaVersion` 2 added it.
  - A `T001` on a draft signed off before gives why in `draft`: `signedOffBy`, `signedOffAt` and `changedAt`, and, when it can tell, `changedBy`, `reason`, and `change`, one of `text`, `sources` or `frontmatter`.
    - `schemaVersion` 3 added it.
  - Its shape is public API.
    - A change to it bumps `schemaVersion`.
    - Its TypeScript type is exported as `CheckReport`.

| Flag                   | Does                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `--bundle <dir>`       | A bundle to check, relative to where you run it; repeat for more.                                                               |
| `--changed`            | Report only on what changed since the base branch.                                                                              |
| `--dry-run`            | With `--fix`: print each fix as a diff, write nothing, and report as if the fixes were made.                                    |
| `--fix`                | Fix what has one obvious fix first, then report the rest.                                                                       |
| `--format <format>`    | `text`, the default, or `json`.                                                                                                 |
| `--review-file <file>` | Write each draft's `T001` to `<file>` as JSON for `okf review-comments`, and leave it out of the annotations; text format only. |
| `--strict`             | Exit `1` on a warning too.                                                                                                      |
| `--help`, `-h`         | Print the usage.                                                                                                                |

### 🤖 In GitHub Actions

This repo publishes a reusable workflow that runs `okf check` on another repo's bundles, so each repo needn't copy the same job:

```yaml
jobs:
  okf:
    name: 📚 OKF records
    permissions:
      contents: read
    uses: jjloneman/okf-tools/.github/workflows/okf-check.yml@<commit SHA> # <release tag>
```

- **Pin it by a full commit SHA**, with the release tag in a comment, so Renovate can update both.
- **It checks out the full history**, and diffs against the branch a pull request targets, or the default branch on a push, so the `--changed` gate sees every change the branch made.
  - On a push to the default branch itself, `--changed` has nothing to compare, so it checks no files; set `changed: false` to check them all.
- **By default it runs the `okf` the repo's own pnpm lockfile installs**, so the version that checks CI is the one that signs records off locally.
  - It reads the pnpm version from `packageManager` in `package.json`, which that path needs.
  - Set `okf-version` to run a version from npm instead, for a repo without pnpm or without okf-tools in its dependencies.
- **Grant the calling job `contents: read`;** the workflow asks for nothing more, unless `review-comments` is on.
- **Its status check is named `<calling job's name> / 🩺 OKF check`**, such as `📚 OKF records / 🩺 OKF check`; a required check names it that way.
- **Findings print as annotations** on the pull request's diff, as `okf check` does in any GitHub Actions run.
- **`review-comments: true` posts each draft's `T001` as a review comment instead**, on the record's file, so the owner can reply to it, and resolve it to acknowledge that the record merges as a draft.
  - Grant the calling job `contents: write` and `pull-requests: write` too, since resolving a thread needs both.
    - The comments job, `💬 OKF review comments`, takes the calling job's permissions, and the check job still reads only.
  - The comment says in plain words why the record is a draft, then lists the last sign-off, when the record was marked as changed and by whom, the reason `okf touch --reason` recorded, and what the branch changed, with times in words, in UTC.
  - It ends with two steps: sign the record off again with `okf verify` and push, or reply with `📝 Leaving this record as a draft on purpose.` and resolve the thread.
    - The reply is for people to read; resolving the thread is what counts.
    - Under `okf.drafts: block`, the comment gives the first step alone, since the check fails until the record is signed off.
    - With `sign-off-comment: true` and someone in `okf.signers` on the default branch, the first step also gives the record's `/okf verify <path>` line in a code block, and the second its `/okf leave-draft <path>` line, which marks the record as left in the sign-off comment for you, each to post as a new comment on the conversation (see [Signing off from GitHub](#️-signing-off-from-github)).
    - With `thread-replies: true` too, each step first says to reply `/okf verify` or `/okf leave-draft` in the thread itself, and keeps the line to post as the other way.
    - Turn it on only once `okf-sign-off.yml` answers replies, with `thread-replies: true` and its relay workflow, and with a version of okf-tools that has `okf review-comments --thread-replies`.
  - Each cited file a comment names, by its path from the repo root, links to its file in the pull request's diff, the Files changed tab, when the pull request changes it.
  - A later run edits its own comment, found by a hidden marker, rather than posting again.
    - A resolved thread stays resolved until the record changes again, and an open one whose draft is gone, as when the record was signed off, is resolved.
    - A resolved thread's comment says so on top, with the commit, and folds the original report away.
  - With a ruleset that requires conversations to be resolved, a draft merges only once someone has resolved its thread.
    - Errors, such as `T006`, still fail the check.
  - A pull request from a fork, any other event, a draft the pull request doesn't change, and a comment GitHub refuses fall back to annotations.
  - The check job runs `okf check --review-file`, and the comments job `okf review-comments`, from the same okf: the repo's own, or `okf-version`.
    - Both need a version of okf-tools that has them.
- **`sign-off-comment: true` also keeps one comment on the pull request's conversation** that lists its draft records and how to sign them off.
  - It needs `review-comments: true`, and a version of okf-tools that has `okf review-comments --sign-off-comment`.
  - It's for a repo that signs off from GitHub with `okf-sign-off.yml` and `commands: true`.
    - Once a record is ready to sign off here, it gives `/okf verify all` in a code block, then `/okf leave-draft all` to leave them as drafts instead, unless the repo blocks drafts, and names who can post them, read from `okf.signers` on the default branch.
    - With no one in `okf.signers`, or when it can't be read, it says to run `okf verify` and push instead, so a repo without `okf-sign-off.yml` can use it too.
  - Each record links to its file in the diff and says where it stands:
    - ready to sign off here;
    - left as a draft, by whom and in which `/okf leave-draft` comment, or because its thread is resolved;
    - or not signable from the conversation because it has no current review comment, such as a draft the pull request doesn't change.
  - Its list is as of the commit its summary line links to.
    - `/okf leave-draft` edits it at once, marking each record it leaves, so long as the list is as of the pull request's head; a `/okf verify` run never edits it.
  - The comments job posts it once the pull request has a draft it changes, then edits that same comment on each run, found by a hidden marker and the bot that posted it.
    - It never posts one on a pull request that never had a draft.
  - Once nothing is waiting, it says so with a ✅, the commit, and when it checked.
    - A run that would change only that time leaves the comment alone.
  - It holds a hidden line for each record ready to sign off, naming the record's text and the commit it was first listed at, and one naming the commit the list is as of.
    - A record's line also says `blocked` under `okf.drafts: block`, and `left`, with the login and the comment, once `/okf leave-draft` leaves it.
    - Another hidden line counts the records that wait but have no line, such as one left out for length, so the status never counts them as done.
    - `/okf verify` signs only what those lines show, so `okf-sign-off.yml` needs this comment: a pull request without it signs nothing off from GitHub.
  - A record's line keeps its commit while the record's text stays the same.
    - Every other draft in the diff gets a listed line no sign-off reads, so a record whose review thread is resolved, then unresolved, keeps its commit too.
    - A record left out for length gets no line.
  - With `sign-off-checkbox: true` too, it offers a checkbox after the records' rows, before the steps, that signs off every record it lists as ready, as `/okf verify all` would, when ticked in a web browser (see [Signing off from GitHub](#️-signing-off-from-github)).
    - It shows only while someone is in `okf.signers` and a record is ready to sign off here that `/okf leave-draft` hasn't left.
    - Each OKF check run writes it unticked, while `/okf leave-draft` keeps it as it was.
  - A comment someone other than the bot ever edited is untrusted, by its whole edit history.
    - The one exception is an edit that only ticks or unticks the checkbox, or saves the text unchanged, which GitHub records as an edit too.
    - A sign-off refuses it, and the next run posts a new comment, keeping the commits of the newest text the bot alone wrote, then empties the old one of its marker.
  - It adds to the review threads, never replaces them, since a `/okf leave-draft` reply in a review thread still resolves that thread.
  - It's posted with the workflow's `GITHUB_TOKEN`, as `github-actions[bot]`.
    - A pull request from a fork gets neither.
- **`sign-off-comment: true` also posts the `OKF drafts` commit status** on the pull request's head, so a ruleset can require it and block the merge while drafts wait.
  - Grant the calling job `statuses: write` too.
  - It's `failure` while a draft the pull request changes waits for a sign-off or `/okf leave-draft`, naming how many, and `success` once none does, including on a pull request that never had a draft.
    - Under `okf.drafts: block`, a left record still counts, since the check fails until it's signed off.
  - It's `error` when the run couldn't read the pull request or write the comment, saying to re-run the OKF check, and a run whose head moved on posts nothing, leaving it to the newer run.
  - `/okf leave-draft` posts it too, `success` once its edit leaves nothing waiting.
  - It's posted with `GITHUB_TOKEN`, so require it from GitHub Actions in the ruleset, which no one else's token can post as.
  - When `okf.signers` can't be read, the comment gives the terminal step alone, and each review thread keeps its text, so a pending `/okf verify` isn't refused because its thread changed.
  - `okf review-comments <file>` posts what `okf check --review-file` wrote, reading `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_EVENT_PATH`, and `GITHUB_SERVER_URL` for the links, as a GitHub Actions job sets them.
    - It exits `1` only when it can't read the file, the file isn't a list of findings, or GitHub refuses the `OKF drafts` status.
    - A run whose pull request has moved on to a newer push annotates its drafts instead, leaving them to the newer run.

| Input               | Does                                                                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bundles`           | Bundle directories to check, one per line. Empty, the default, reads `okf.bundles` from `package.json`.                                                                     |
| `changed`           | Report only on the files the branch changed, as `--changed` does. `true` by default.                                                                                        |
| `node-version`      | The Node version to run on, as `actions/setup-node` reads it. `lts/*` by default.                                                                                           |
| `okf-version`       | A version of `@jjloneman/okf-tools` to run from npm. Empty, the default, runs the repo's own.                                                                               |
| `review-comments`   | Post each draft's `T001` as a pull request review comment, instead of an annotation. `false` by default.                                                                    |
| `sign-off-checkbox` | Offer a checkbox in the sign-off comment that signs off every ready record when ticked. Needs `sign-off-comment`, and `checkbox` in `okf-sign-off.yml`. `false` by default. |
| `sign-off-comment`  | Keep one comment on the pull request listing its drafts and how to sign them off. Needs `review-comments`. `false` by default.                                              |
| `strict`            | Fail on warnings too, as `--strict` does. `false` by default.                                                                                                               |
| `thread-replies`    | Have each review comment also say to reply with its command in the thread. Needs `sign-off-comment`. `false` by default.                                                    |

### ✍️ Signing off from GitHub

A second reusable workflow signs a pull request's drafts off for the person who asks, from a comment on the pull request, a tick of the sign-off comment's checkbox, a reply in a draft's review thread, or a run on the Actions tab, so signing off needs no terminal:

```yaml
on:
  issue_comment:
    types: [created, edited]
  workflow_dispatch:
    inputs:
      paths:
        default: all
        description: The records to sign off, from the repo root, split by commas, or all.
        required: true
        type: string
      pull-request:
        description: The pull request's number.
        required: true
        type: number
  workflow_run:
    types: [completed]
    workflows: [🔁 Sign-off relay]

jobs:
  sign-off:
    name: ✍️ Sign off
    permissions:
      pull-requests: write
      statuses: write
    secrets:
      OKF_SIGN_OFF_CLIENT_ID: ${{ secrets.OKF_SIGN_OFF_CLIENT_ID }}
      OKF_SIGN_OFF_PRIVATE_KEY: ${{ secrets.OKF_SIGN_OFF_PRIVATE_KEY }}
    uses: jjloneman/okf-tools/.github/workflows/okf-sign-off.yml@<commit SHA> # <release tag>
    with:
      checkbox: true
      commands: true
      environment: okf-sign-off
      manual: true
      okf-version: <version>
      thread-replies: true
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
  - It needs `sign-off-comment: true` in `okf-check.yml`, whose comment on the pull request lists its drafts and gives the line to post, while each review comment gives its record's own line (see [In GitHub Actions](#-in-github-actions)).
- **Or tick the checkbox in the sign-off comment**, in a web browser, to sign off every record it lists as ready, as `/okf verify all` would.
  - The GitHub mobile app can't tick it, so post `/okf verify all` there instead.
  - It needs `sign-off-checkbox: true` in `okf-check.yml`, `checkbox: true` here, and `edited` in the caller's `issue_comment` types, as the example has.
  - The run reads the comment's edit history for your tick, at the time GitHub's event names, so it signs only for the person who ticked.
    - An edit that changes anything else, or unticks it, does nothing.
    - If the history doesn't show the tick yet, it says so on the pull request: untick the box and tick it again.
  - It reacts to nothing, since the comment is the bot's, and says why on the pull request when it refuses a record, as a comment's run does.
  - The box stays ticked until the next OKF check rewrites the comment, such as the one the sign-off commit starts; to ask again before then, untick it and tick it again.
  - It ends quietly for an edit of any comment but the one the OKF check keeps now; for anyone `okf.signers` doesn't name, the run fails, saying why only on the Actions tab.
- **Or reply in the draft's review thread**, with a first line of `/okf verify` alone, in any case.
  - The lines after it are yours.
  - It signs off that thread's record, at the text the thread shows, and nothing else.
  - GitHub runs a reply's `pull_request_review_comment` from the pull request's merge ref, which the environment below refuses, so a second workflow in the repo relays it.
  - It holds no secrets and does nothing; its run ending starts the caller's `workflow_run` from the default branch:

    ```yaml
    name: 🔁 Sign-off relay
    on:
      pull_request_review_comment:
        types: [created]
    permissions: {}
    jobs:
      relay:
        if: ${{ startsWith(github.event.comment.body, '/okf ') }}
        name: 🔁 Relay a reply
        permissions: {}
        runs-on: ubuntu-latest
        steps:
          - run: echo "The sign-off workflow answers this reply from the default branch."
    ```

  - The caller's `workflow_run` names the relay by its `name`, so keep the two the same.
  - The relay's `if` only saves runs: its run carries no reply, and a pull request can change its own copy.
    - So `okf sign-off` reads only what GitHub wrote of the run, who commented, when, and on which pull request, then finds the replies through GitHub's API.
  - It answers each of that person's replies in a thread `review-comments` started:
    - whose first line is a command;
    - that no one edited;
    - that showed in the ten minutes before the relay's run was created;
    - and that it hasn't reacted to yet.
  - Several replies, such as a review's, are answered in one run, and every record they sign goes in one commit.
  - It reacts to each reply with a thumbs up or a thumbs down, and says why in the thread, never on the conversation.
  - A reply that names records, such as `/okf verify all`, is refused, since a reply asks for its own thread's record alone.
  - So is each reply when one run gets both a `/okf verify` and a `/okf leave-draft` reply for the same record.
  - A reply the run couldn't react to, which it says on the Actions tab, may be answered again by the run of your next reply within ten minutes, which refuses a record it already signed off.
  - A bot's reply starts no job.
  - A reply in a pull request from a fork starts it, but it ends quietly, since GitHub names no pull request for the fork's relay run.
  - With `thread-replies: true` in `okf-check.yml` as well, each review comment says to reply (see [In GitHub Actions](#-in-github-actions)).
- **Or leave records as drafts the same way**, with a first line of `/okf leave-draft all`, or `/okf leave-draft` and the records, such as `/okf leave-draft docs/a.md`, or a reply of `/okf leave-draft` alone in the record's review thread.
  - The lines after it can say why.
  - A comment runs every check below that a sign-off runs on the sign-off comment's line, then writes `left` with who asked on each record's line, rewrites its row and the summary, and posts the `OKF drafts` status (see [In GitHub Actions](#-in-github-actions)).
    - It refuses when the sign-off comment lists the drafts as of an older commit than the pull request's head: wait for the OKF check on the latest commit, then ask again.
    - It edits the comment once, with the job's own `GITHUB_TOKEN`, so the comment stays `github-actions[bot]`'s alone and a sign-off still trusts it.
    - It posts `success` only once it reads the comment back at the head with nothing left waiting, and checks once more after, so a CI run that rewrote the comment meanwhile doesn't leave a stale `success`.
    - It refuses when its edit would make the comment longer than GitHub takes: leave fewer records at once.
    - It resolves no review thread.
  - A reply in a review thread still replies in each of the record's open draft review threads with `📝 Leaving this record as a draft on purpose`, naming who asked and linking their reply, and resolves the thread, and posts no status.
    - A thread that already holds the same person's note, from a run that couldn't resolve it, is only resolved.
  - It commits nothing.
  - A record already left at its current text counts as left, so asking twice does no harm, and a comment still posts the status.
  - It refuses a record the repo blocks drafts for with `okf.drafts: block`, since it can't merge as a draft: sign it off instead.
  - Resolving threads needs the app's contents write as well as pull requests write, which the app below already has.
- **Or run it from the Actions tab, from the default branch,** with the pull request's number, and the records to sign off, split by commas, or `all` in any case.
- **It signs a record off only when:**
  - whoever ran it has write access, and `okf.signers` on the default branch maps their login to the actor they sign as, whatever the login's case;
    - so a pull request can't add its own author.
  - the run started from the default branch, whose copy of the workflow is the reviewed one, as a comment's always does, and is a first attempt;
    - since a re-run keeps the first run's sender whoever re-runs it.
  - a comment's sender is its author, whom GitHub names, and a relay run is a first attempt that its actor started;
  - the pull request is open, and its branch is in the same repo;
  - the sign-off comment from `sign-off-comment: true` (see [In GitHub Actions](#-in-github-actions)) lists the record as ready to sign off, on a hidden line naming the record's text at the pull request's head, and no one but the bot ever edited that comment, but to tick or untick its checkbox;
    - so nothing is signed off that changed after the comment showed it.
  - the comment showed that line, unbroken since, from before the second the run started, or the command's comment or reply was posted, or the checkbox was ticked;
    - so a run that waited in the queue signs nothing its starter couldn't have read.
  - for a reply, its own review thread is also open, edited by no one but the bot, names the record's text at the head, and was posted or last edited before the reply;
  - no review thread at the record's current text was resolved to leave it as a draft;
    - `all` skips such a record, and one asked for by name is refused until someone unresolves its thread.
  - `all` also skips a record `/okf leave-draft` left on its line, but naming it signs it, unless it was left at or after the second you asked, so no one overrides a choice they couldn't have seen.
  - and every file in the repo the record's `sources` cite is the same at the head as at the commit the record's line names, the one the comment first listed it at;
    - so a change to a cited file that the comment never showed isn't signed over.
    - Check the record against the file, re-stamp it with `okf touch`, and push: the OKF check then lists it for the new commit.
    - A comment from an older OKF check has no such lines, so a sign-off is refused until the OKF check runs again; use the same release for `okf-check.yml` and `okf-sign-off.yml`.
- **It refuses every other record**, and says why in a comment on the pull request, as it does for `all` when the comment lists nothing ready to sign off, or when the pull request has no sign-off comment.
  - A run that fails the branch, re-run or signer checks only prints why on the Actions tab, so no one else can make the app comment.
- **It never checks the pull request out.**
  - It reads each record at the head through GitHub's contents API, and signs it off in memory as `okf verify --yes --by <actor>` would.
    - It refuses each record `okf verify` would refuse or skip, such as one already signed off or a symlink, so one doesn't stop the rest.
  - It commits the rest in one commit through GitHub's API, only while the branch is still at the head it read them at.
    - So a branch that moved on meanwhile refuses the commit.
    - The pull request's checks run on it, and the next OKF check resolves the signed-off threads.
  - A record over 1 megabyte is refused, since the contents API sends no more, and so is one GitHub fails to send, each on its own.
  - It reads `okf.signers` at the default branch's commit when the job runs, found by the branch's exact ref.
    - So no branch or tag named like the default branch can stand in for it.
    - Someone taken out of it while the run waited no longer signs.
- **Grant the calling job `pull-requests: write` and `statuses: write`,** as the example does, which the job passes to `okf sign-off` as `OKF_ACTIONS_TOKEN`, so `/okf leave-draft` can edit the sign-off comment and post the `OKF drafts` status as `github-actions[bot]`; the app's token makes every other call.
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
  - It doesn't require provenance, and okf-tools' own dependencies install at the newest versions their ranges allow.
  - `okf-version` is required, and should be the release the workflow's commit is tagged with, since the workflow and `okf sign-off` change together.
- **Only a run of `workflow_dispatch`, `issue_comment` or `workflow_run` signs anything**; every input is off by default.
  - `issue_comment` and `workflow_run` always run the default branch's copy of the caller.
    - So the comment command works only once that copy lists the trigger and its `okf-version` has the command.
    - A reply works only once the relay is on the default branch too.
  - Every comment on an issue or pull request starts a run of the caller, whose job is skipped unless it's a command.
    - With `edited` in its types, every edit of one does too, and the job runs only for a person's edit of the bot's sign-off comment that leaves its checkbox ticked.
  - A review comment that opens with `/okf ` starts a relay run and then the job, which ends quietly when no reply asks anything.
- **One run at a time signs each pull request for each person** from a comment or a manual run, and one from replies.
  - GitHub keeps only the newest run waiting behind each, and cancels the one it replaces, which posts nothing: ask again.
  - A reply needs no asking again, since only your newer reply's run replaces a reply's, and it answers that reply too.
  - Someone else's command never cancels yours.
  - When two runs overlap, such as two people's, or your reply's and your comment's, each commits only over the head it read.
    - So a run whose branch moved on after it read it is refused, and says to ask again.

| Input            | Does                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkbox`       | Sign off every ready record when someone ticks the sign-off comment's checkbox, from the caller's `issue_comment` with `edited` in its types. `false` by default.                     |
| `commands`       | Sign off from a new `/okf verify` comment on a pull request, or leave drafts from a `/okf leave-draft` one, from the caller's `issue_comment`. `false` by default.                    |
| `environment`    | The environment that holds the app's secrets, which only the default branch may deploy to. Required.                                                                                  |
| `manual`         | Sign off from a run of the caller's `workflow_dispatch`, with the inputs `pull-request` and `paths`. `false` by default.                                                              |
| `node-version`   | The Node version to run on, as `actions/setup-node` reads it. `lts/*` by default.                                                                                                     |
| `okf-version`    | The version of `@jjloneman/okf-tools` to run from npm. Required.                                                                                                                      |
| `thread-replies` | Sign off from a `/okf verify` reply in a draft's review thread, or leave its record from a `/okf leave-draft` one, from the caller's `workflow_run` on its relay. `false` by default. |

| Secret                     | Holds                                                     |
| -------------------------- | --------------------------------------------------------- |
| `OKF_SIGN_OFF_CLIENT_ID`   | The app's client ID, stored in `environment`. Required.   |
| `OKF_SIGN_OFF_PRIVATE_KEY` | The app's private key, stored in `environment`. Required. |

- **`okf sign-off` is the command the workflow runs.**
  - It reads the run's event, and commits through GitHub's API with the workflow's token.
  - Never run it yourself.

### 📏 Rules

| Code | Rule                          | Severity | Finds                                                                                                                                                 |
| ---- | ----------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| E002 | `frontmatter-parses`          | error    | Frontmatter that isn't valid YAML, isn't a mapping, or has a near-miss fence (§4).                                                                    |
| E004 | `subfolder-index-frontmatter` | error    | An `index.md` below the bundle root with frontmatter (§8).                                                                                            |
| E005 | `log-date-heading`            | error    | A `log.md` `##` heading that isn't a real `YYYY-MM-DD` date (§9).                                                                                     |
| E006 | `log-frontmatter`             | error    | A `log.md` with frontmatter (§9).                                                                                                                     |
| E007 | `frontmatter-unique-keys`     | error    | A key given twice in one mapping (§4).                                                                                                                |
| I201 | `stale`                       | info     | A record past its `stale_after` (§5.5).                                                                                                               |
| I204 | `no-current-verification`     | info     | A record whose every `verified` event is older than its `generated.at`, which consumers read as unverified (§5.3); not a draft, which `T001` reports. |
| W101 | `timestamp-format`            | warning  | A `generated.at`, `verified[].at`, or `stale_after` that's neither a date-time with an offset nor a date (§5).                                        |
| W102 | `generated-shape`             | warning  | A `generated` that isn't a mapping with a `by` (§5.2).                                                                                                |
| W103 | `actor-format`                | warning  | A `generated.by` or `verified[].by` in neither actor form (§7).                                                                                       |
| W104 | `verified-event-shape`        | warning  | A `verified` event without both `by` and `at`, which consumers ignore (§5.2).                                                                         |
| W105 | `status-value`                | warning  | A `status` other than `draft`, `stable`, or `deprecated` (§5.4).                                                                                      |
| W108 | `footnote-source`             | warning  | A footnote whose label is no `sources` entry's `id` (§5.1).                                                                                           |
| W110 | `tags-list`                   | warning  | `tags` written as one string or a mapping, not a list (§4.1).                                                                                         |
| W115 | `link-target`                 | warning  | A link in a record or an `index.md` to a path in the bundle that doesn't exist, such as a deleted record's (§6.1).                                    |
| W116 | `path-target`                 | warning  | A `superseded_by` that resolves to no file, or a root `license` that's neither SPDX nor a file (§6.2, §8.1).                                          |
| W117 | `string-quoted`               | warning  | A `type`, `title`, `description`, `status`, or `okf_version` YAML would read as a number or boolean (§4).                                             |
| W118 | `log-date-order`              | warning  | A `log.md` date heading newer than the one before it (§9).                                                                                            |
| W119 | `path-root-fallback`          | warning  | A bare `superseded_by` that resolves only from the bundle root, through v0.2's fallback; write it with a `/` (§6.2).                                  |
| W120 | `not-a-concept`               | warning  | Markdown with no frontmatter, or no `type`, which consumers skip (§3.2).                                                                              |
| W122 | `date-only-trust-time`        | warning  | A `generated.at` or `verified[].at` with a date but no time (§5).                                                                                     |
| W123 | `superseded-by-status`        | warning  | A `superseded_by` on a record that isn't `status: deprecated`, where it means nothing (§5.4).                                                         |
| W125 | `bundle-version`              | warning  | A bundle with no root `index.md`, or one without `okf_version` (§8.1).                                                                                |

- **The gaps in the numbering are upstream rules okf-tools doesn't run yet**, such as those on `sources` and attested computations.

- **A link resolves from its own file's folder**, or from the bundle root when it starts with `/` (§6).
  - In a bundle whose root `index.md` declares `okf_version` 0.2 or earlier, or no version, a bare link that resolves only from the bundle root passes too, as v0.2 bundles wrote them.
  - A bare `superseded_by` that does warns as `W119`.

### 🔏 Trust rules

okf-tools' own rules, whose `T` codes upstream doesn't use:

| Code | Rule               | Severity                 | Finds                                                                                                                                                                                                                                                      |
| ---- | ------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T001 | `draft`            | info, or as `okf.drafts` | A record still `status: draft`; one re-stamped since a sign-off names it, and says whether its text changed since the base branch, naming the cited sources the branch changed when it didn't, and quotes the `okf touch --reason` it was re-stamped with. |
| T002 | `verified-draft`   | warning                  | A `status: draft` record with a current sign-off, which `okf verify` would have set `stable`.                                                                                                                                                              |
| T003 | `generated-ahead`  | warning                  | A `generated.at` later than now, as a wrong time zone writes it, which no sign-off made now passes.                                                                                                                                                        |
| T004 | `verified-ahead`   | warning                  | A `verified[].at` later than now, which would hide every change until then.                                                                                                                                                                                |
| T005 | `self-verified`    | warning                  | A current sign-off by the actor in `generated.by`, so no one else has checked the record.                                                                                                                                                                  |
| T006 | `unstamped-change` | error                    | A body changed since the base branch under a sign-off the base already held that still counts.                                                                                                                                                             |
| T007 | `source-changed`   | warning                  | A file in the repo that `sources` cites, changed beyond its layout and where its named imports come from or a rename with no change, in a commit outside the history of the record's re-stamps and sign-offs.                                              |
| T008 | `source-gone`      | error                    | A file in the repo that `sources` cites, which git history has but the working tree doesn't, naming the new path when git renamed it with no change, or a module's with none but its layout and where its imports come from.                               |

### 🏠 House rules

- **Conventions the spec leaves open, which a repo turns on in `okf.rules`.**
  - Their `H` codes upstream doesn't use.
  - Every one is off until named:

```json
{
  "okf": {
    "rules": {
      "index-entry-missing": "error",
      "tags-count": ["warn", { "max": 10, "min": 5 }],
      "tags-layout": ["warn", { "layout": "block" }],
      "tags-sorted": "error",
      "tags-vocabulary": ["error", { "tags": ["checks", "cli", "spec"] }]
    }
  }
}
```

| Code | Rule                  | Options                                  | Finds                                                                                                          |
| ---- | --------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| H001 | `tags-required`       |                                          | A record with no tags.                                                                                         |
| H002 | `tags-sorted`         |                                          | Tags out of alphabetical order, at the first out of place.                                                     |
| H003 | `tags-kebab-case`     |                                          | A tag that isn't lower-case words of letters and digits joined by `-`.                                         |
| H004 | `tags-vocabulary`     | `tags`, the vocabulary; required         | A tag the vocabulary doesn't list.                                                                             |
| H005 | `tags-layout`         | `layout`: `block`, `flow`, or `any`      | `tags` written in the other layout; `any`, the default, finds nothing.                                         |
| H006 | `tags-count`          | `min` and `max`, by default `5` and `10` | A record with fewer or more tags.                                                                              |
| H007 | `index-entry-missing` |                                          | A record no line in its nearest `index.md` links to.                                                           |
| H008 | `index-entry-stale`   |                                          | A record whose index line differs from the title and description it now has.                                   |
| H009 | `index-entry-order`   |                                          | A record whose index line sorts before the line above it, by title ignoring case.                              |
| H010 | `source-uncited`      |                                          | A `sources` entry no footnote in the body cites by its `id`.                                                   |
| H011 | `wikilink`            |                                          | A `[[wikilink]]` in a record's body, which OKF doesn't read as a link (§6.1).                                  |
| H012 | `key-order`           | `order`, the keys to put first; required | A top-level key out of that order; keys it doesn't list belong after it, as they were.                         |
| H013 | `sources-sorted`      |                                          | A `sources` entry whose `id` sorts before the one above it, at the first out of place.                         |
| H014 | `issue-links`         | `url`, the issues' URL; required         | An issue cited as `#N` in a record's body, outside code, HTML comments and tags, that no link there points to. |

- **`warn` reports a warning, and `error` an error,** which fails the run.
- **A name, level, or option `okf check` doesn't know is refused**, so a typo can't turn a rule off unnoticed.
- **The index rules judge an index as `okf index` would write it**, so running `okf index` clears them.
  - Each reports on the record, naming its index line, so `--changed` catches a record a branch retitled.
  - An index `okf index` can't read is reported under each index rule turned on.
  - A line linking to a record that's gone is `W115`'s.
- **`issue-links` judges a link by its target**, whatever its text: `url` then the number, such as `https://github.com/<owner>/<repo>/issues/` then `12`.
  - Under a `url` ending in `issues/`, the same number under `pull/` counts too, since GitHub redirects between them.
  - It reports each issue once, at its first mention.
  - A `#N` inside a link's text, a reference-style link's only when the record defines its label, in code, right after a letter, a digit, a `/`, a `#` or `&`, as in `owner/repo#12`, or followed by a letter, a digit, or a `-` and one of those, isn't one.
  - An autolink, `<url>`, counts as a link.
  - `okf check --fix` links it reference-style: `#12` becomes `[#12]`, with `[#12]: <url>12` at the end of the record.
  - A `## Links` line on what the issue settled is still yours to write.
- **A footnote with no source and a broken link are spec rules**, `W108` and `W115`, since upstream checks both.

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

| Rule                  | Fix                                                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tags-sorted`         | Sorts `tags` in place, flow or block, keeping each tag's quotes.                                                                                               |
| `tags-layout`         | With `block`, rewrites a flow list as a block list; a comment after it moves to `tags:`.                                                                       |
| `sources-sorted`      | Sorts `sources` by `id`, moving each entry as written, comments inside it included.                                                                            |
| `key-order`           | Moves each top-level key, with its lines, into the order `order` lists.                                                                                        |
| `index-entry-missing` | Writes the record's nearest `index.md` as `okf index` would.                                                                                                   |
| `index-entry-stale`   | The same.                                                                                                                                                      |
| `index-entry-order`   | The same.                                                                                                                                                      |
| `issue-links`         | Writes each bare `#N` as `[#N]`, and defines `[#N]: <url>N` once at the end of the record.                                                                     |
| `source-gone`         | Points the `resource` at the path git renamed the file to with no change, keeping its quotes, and rewrites the old path wherever the entry's `title` names it. |

- **It fixes only what `okf check` reported**, so `okf.rules` and `okf.exclude` decide what it touches.
  - Under `--changed`, it fixes the files the branch changed, the indexes that list them, and the records reported for citing a changed file.
  - It fixes a record with a `T007` finding too, and once the fix is committed the warning stays, since only a re-stamp or a sign-off counts as the record having seen its sources.
  - It stays before the fix is committed, too: an uncommitted fix leaves `generated` and `verified` as they were, so an uncommitted change to the source still counts.
  - An index fix writes the index as `okf index` would, so its other stale lines and its tag index are synced too.
- **It never edits `generated` or `verified`**, and commits nothing.
  - A frontmatter or index fix leaves a sign-off holding.
  - It doesn't link an issue in a record whose sign-off still counts, since that would change the body under the sign-off and fail `T006`; see below.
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
  - an issue in a record whose sign-off still counts: re-stamp it with `okf touch`, run `okf format` again, and sign it off again;
  - a renamed source's `resource` that an alias names, that carries an anchor, or that's a block scalar, or a new path with a character other than a letter, a digit, `_`, `-`, `.` or `/`, which `T008` names from the repo root instead.
- **It writes as `okf verify` does:** never through a symlink, only over a file still holding the text it checked, and all or nothing.
- **Prettier leaves its output alone,** at Prettier's defaults, so a repo can run both.
- **Under `--format json`**, the fixes print on stderr and the report of what's left on stdout.
- **With `--dry-run`**, it prints each fix as a diff and `Would fix <file>.`, writes nothing, and reports what a real run would leave, with its exit code.

## 🧭 Agents

- **Much OKF authoring now happens in a chat with a coding agent, and the non-interactive mode exists for that:**
  - the owner edits a record with the agent until it meets their bar;
  - then asks the agent to verify it, which it does with `--yes`.

`okf init` writes these rules into `AGENTS.md`, between its markers, and refreshes them when run again:

```md
<!-- Written by `okf init` from @jjloneman/okf-tools. Run it again to refresh this block, and keep the repo's own rules outside it. -->

## OKF records

The Markdown files in the bundles that `okf.bundles` lists in `package.json` are [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) records. okf-tools follows OKF v0.3; `okf migrate` moves a v0.1 or v0.2 bundle to it.

- **Start a new record with `okf new <record> --type <type> --by <producer>/<version>`**, such as `--by claude-code/2.1.316`, which writes it as `status: draft` with `generated` stamped from the clock, and lists it in its index; then write its body.
- **List in `sources` each repo file or folder a record was written from**, with `resource` relative to the record's folder, such as `../../src/git.ts`, and footnote each claim it rests on with a footnote whose label is the source's `id`, such as `[^git]`, so `okf check` warns when a cited file changes after the record was written or signed off.
  - Cite files, or a folder only when the record covers all of it, and leave out a file nearly every change touches, such as `package.json`, which would warn on every release.
- **When you edit a record, other than an edit that changes only its `tags`, the order of its `sources`, the order of its top-level keys, a path in one of its `sources` entries, in the `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from, or several of these, re-stamp it with `okf touch <record>... --by <producer>/<version> --draft`**, which sets `generated` from the clock and a `stable` one back to `status: draft`, keeping its `verified` entry, so it shows as changed until it's signed off again.
  - A reorder of `sources` keeps `generated` and `status`, since a footnote cites its source by `id`, so the order changes no claim. Adding, removing, or editing an entry is re-stamped as usual.
  - A reorder of the top-level keys, such as `okf format` makes under the `key-order` house rule, keeps them too, since a key means the same wherever it sits.
  - A path in `sources` that follows its file's rename with no change keeps them too, since the file says what it said, and so does one that follows a JavaScript or TypeScript module moved with no change but its layout and where its imports come from; `okf format` writes it when `okf check` reports `T008` with the new path, in the entry's `resource` and wherever its `title` names the old path whole, and when `T008` says to cite it by hand, change only that path, in both. A rename with any other change is re-stamped as usual.
  - Never type `generated.at` by hand; a wrong time makes a record look changed, or not.
- **Never add or change a `verified` entry yourself.** Signing a record off is the person's call.
- **Verify only when the person asks you to**, with `okf verify --yes <record>...`, naming the files they approved.
  - Pass `--changed` instead only when they asked for every changed record.
  - Never verify a record as a side effect of drafting or editing it.
- **Give each record 5 to 10 specific tags**, so a search finds it by any term a reader would type:
  - its topic, and the area of the repo it covers;
  - the tools and products it names;
  - the task or problem it's about;
  - the words someone searching for it would type, common synonyms included.
- **Reuse the bundle's tags first.** List them with `okf tags`, which reads every layout, rather than `grep`, and add a new tag only when none fits.
  - Prefer specific tags to broad ones: a tag most of the bundle's records carry helps no search.
  - Never add a near-duplicate of a tag the bundle has, such as its plural or another spelling.
- **Write `tags` as a block list**, one `- tag` per line, sorted, in kebab-case, even where upstream's examples show a one-line `[a, b]` list, which okf-tools reads as the same tags.
- **A change to `tags` alone keeps `generated` and `status`**, so a signed-off record stays signed off: don't run `okf touch` for it.
  - Any other change in the same edit, to the body or another field, `title` and `description` included, is re-stamped as usual, apart from a reorder of `sources` or of the top-level keys, or a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from.
  - Run `okf index` after it, which syncs each tag index.
- **Where `okf.rules` in `package.json` turns on a tag rule, it wins over these:**
  - `tags-count`'s `min` and `max` replace 5 to 10;
  - `tags-layout` with `flow` means a one-line `[a, b]` list;
  - `tags-vocabulary` allows only the tags it lists, so ask the person before adding one to it.

Run `okf guide` through the repo's package manager, such as `pnpm exec okf guide`, for every okf-tools command and when you may run each, printed from the installed version.
```

- **`okf guide` prints the same rules, then each command and when an agent may run it, from the version installed in the repo**, so an agent reads guidance that matches its commands.
  - It prints Markdown with no `[okf]` prefix, reads nothing, and exits `0`, or `1` when given any argument but `--help`.

- **The agent signs as the person** (the configured `okf.verifiedBy`), since the approval is theirs.
- **A repo that wants a stricter rule can say so** in its own agent instructions, outside the block.

### 🧩 Skills

`okf init` also installs three [Agent Skills](https://agentskills.io) in `.claude/skills`, where Claude Code finds them, from the installed version:

| Skill              | Use it to                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `okf-record`       | Draft or edit a record: start it with `okf new`, re-stamp it with `okf touch --draft`, and leave it a draft; or audit a bundle's tags. |
| `okf-review`       | Summarize what changed in each record since its last sign-off, from `okf status` and `okf diff`, for the owner.                        |
| `okf-architecture` | Create, update, or audit a `type: Architecture` record, written from the code it lists in `sources`.                                   |

- **okf-tools never writes `verified`, and neither does any skill.**
  - The person signs a record off with `okf verify`, or an agent runs `okf verify --yes` when they ask it to, naming the records.
- **No skill types a timestamp:** `okf new` and `okf touch` stamp `generated` from the clock.
- **For what goes in a record**, such as sources, footnotes, and types, `okf-record` points at upstream's [okf-generate](https://github.com/open-knowledge-format/open-knowledge-format/tree/527e81aff55992be21507e97004286789126f88c/skills/okf-generate) skill.
  - It also says to cite in `sources` the repo files a record was written from, so `okf check` warns when one changes.
  - Where okf-generate records a `human:<id>` verification when the person confirms the content, okf-tools leaves every sign-off to `okf verify`.
- **`okf guide` lists each skill** and when to load it.
- **A skill is rewritten whole on every `okf init`**, so to change one:
  - copy it to a folder with another name;
  - set its `name` to match;
  - and delete its `Written by` line.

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
  - The agent block, `okf guide`, and the `okf-record` skill all print the same tag rules.
- **A change to `tags` alone keeps `generated` and `status`**, so retagging a signed-off record leaves it signed off.
  - Tags help a reader find a record; they don't change what it says.
  - Any other change in the same edit, `title` and `description` included, is re-stamped with `okf touch` as usual, apart from a reorder of `sources` or of the top-level keys, or a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from.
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
- **It reads each record's frontmatter**, so it finds a block list, a one-line flow list, and a flow list Prettier wrapped alike, which `grep '^tags:'` doesn't.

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

- **`signOffRecord` is the sign-off `okf verify` makes**: `verifyRecord`'s edits, then the reason `okf touch --reason` gave, `x-okf-restamp-reason`, taken out.
  - `verifyRecord` edits only `status` and `verified`, leaving the reason in place, so call `signOffRecord` to sign a record off.
  - `findSignOffProblem` says why it would refuse a record.
- **`verifyRecord` takes an optional `style`**, one of `ENTRY_STYLES` (`match`, `inline`, `block`), as `okf.style` describes, `match` when not given.
- **`verifyRecord` takes the sign-off's `at` as RFC 3339 profiles ISO 8601:** a date, `T`, a time to the minute or finer, and a zone, such as `2026-10-02T13:30:00Z` or `2026-10-02T15:30+02:00`.
  - It refuses any other, so every sign-off it writes can be dated.
- **A refusal has a `kind` to switch on**, one of `REFUSAL_KINDS` (`invalidParams`, `invalidYaml`, `noFrontmatter`, `unsupportedLayout`), beside its `reason` in words.
- **`readRecordSummary` reads what it can even of frontmatter that isn't valid YAML.**
  - `findFrontmatterProblem` says when it isn't, or when a block is almost right.
  - `findEditProblem` says why `verifyRecord` would refuse a record.
- **A summary's `status` is a status OKF defines, or `undefined`.**
  - `writtenStatus` is the status as written, `undefined` when there's none (or it's empty or null).
- **`getRecordState` needs only a summary's `generatedAt` and `verifiedAt` (`RecordTimes`)**, and never reads the clock: a `generated.at` ahead of it is judged like any other.
- **`getTrustTier` calculates a record's tier**, one of `TRUST_TIERS` (`unverified`, `machine-confirmed`, `human-reviewed`), from a summary's `generatedAt` and `verifications` (`TrustTimes`), every `verified` event with a `by` and an `at`.
  - It reads the clock, so a sign-off ahead of it doesn't count.

- **A summary's `staleAfter` is the record's `stale_after` as written, or `undefined`.**
  - Its `description` is the record's `description`, and its `tags` the record's tags, each once, whatever the list's layout.
- **`StatusReport`**, with `StatusRecord`, `StatusGroup`, and `StatusSkipped`, types what `okf status --format json` prints.
- **`TagsReport`**, with `TagCount` and `TagsSkipped`, types what `okf tags --format json` prints.

- **`run` is the CLI itself**, for calling it in-process.
  - It never throws and resolves to the exit code.
  - Its `program` is `okf` or `okf-verify`, which takes the command as the first argument or not, and runs as `okf-verify` when left out.

## 🛠️ Development

- **Developing needs Node 26 and pnpm**, for the shared tooling from [jj-kit](https://github.com/jjloneman/jj-kit).
- **The published package still runs on Node 22 or later.**

| Script                   | Does                                                    |
| ------------------------ | ------------------------------------------------------- |
| `pnpm check`             | Lint with fixes, format, typecheck, then `okf:check`.   |
| `pnpm test`              | Run the tests.                                          |
| `pnpm test:coverage`     | Run them with the 100% coverage gate.                   |
| `pnpm lint:package`      | Build, then run publint and Are the Types Wrong.        |
| `pnpm okf <command>`     | Run `okf` from source.                                  |
| `pnpm okf:check`         | Run `okf check --strict` on both bundles, as CI does.   |
| `pnpm okf:verify`        | Run the CLI from source.                                |
| `pnpm changeset`         | Add a changeset for the next release.                   |
| `pnpm changeset --empty` | Add an empty changeset, for a PR that releases nothing. |

- **`pnpm install` sets this clone up:** its `prepare` script
  - points `core.hooksPath` at `.githooks/`;
  - and runs `okf init --git-config-only` from source, so git merges both bundles' records with the merge driver.

- **This repo dogfoods the tool**, each of its bundles signed off with `pnpm okf:verify`:
  - its design decisions are an OKF bundle in [docs/decisions/](docs/decisions/index.md);
  - what it knows of other OKF tools is a second, in [docs/references/](docs/references/index.md).

See [AGENTS.md](AGENTS.md) for the conventions.

## 📄 License

[MIT](LICENSE)
