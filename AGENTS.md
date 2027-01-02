# 🤖 AGENTS.md

Conventions for any AI agent (or human) working in this repo. Read top to bottom before editing.

## 🎯 Purpose of this repo

`@jjloneman/okf-tools` is a small, public npm package of tools for [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) bundles. It ships one binary, `okf`, whose first argument names a command; [docs/layout.md](docs/layout.md#-commands) lists each command, and the [README](README.md) documents them.

- **Interactive by default.** Without `--yes`, it prompts in a terminal and refuses to start without one.
- **`--yes` runs without prompts**, but only against an explicit selection: `--changed`, or named record paths. `--yes` alone is a usage error.
- **Verification is the person's call.** An agent runs `--yes` only when the person has asked it to verify those records, naming the files rather than passing `--changed` unless they asked for all of them. Never verify a record as a side effect of drafting or editing it.
- **It never pushes and never passes `--no-verify`** to git, in either mode.
- **Spec links are permalinks to commit `527e81a` of `open-knowledge-format/open-knowledge-format`**, the v0.3 text okf-tools follows, which the README names. Never link the spec by branch, since it has moved homes twice; a new pin changes every link at once.
- **Read the spec's section before any change to an OKF field or its meaning, and cite it:** `okf spec --section <n>`, or `spec/SPEC.md`, the pinned text.

## 🗂️ Project layout

[docs/layout.md](docs/layout.md) says what each file holds, and the rules that come with some, such as the line a new command adds in `src/cli.ts` and `src/guide.ts`, or the schema version a JSON report's change bumps.

- **Read the lines for the files a change touches before making it**, and update them in the same PR when a file is added, moved, renamed, split or removed, or its job changes.
- `src/` — the package, one concern per file, each with its `*.test.ts` beside it; `src/cli/` holds each command's runner, `src/options/` each command's options and usage, and `src/frontmatter/` the pure reads and edits of a record's frontmatter.
- `scripts/` — the spec watch, the release stamp and the owner-approval workflow's test: tested and covered like `src/`, never published.
- `test/` — the fixtures and helpers several test files share, each imported as `#test/<name>`.
- `docs/decisions/` and `docs/references/` — the repo's two OKF bundles (see [Design decisions](#-design-decisions) and [References](#-references)).
- `docs/layout.md`, `docs/workflows.md` and `docs/writing.md` — what each file holds, what each workflow does, with the rules for changing it, and how to word what people read.
- `spec/` — the pin, `upstream.json`, and the pinned spec's verbatim copy, `SPEC.md`, with its license, which ship (see [Spec watch](#-spec-watch)).
- `assets/` — the logo and the social preview card, as SVG sources and PNG renders.
- `.changeset/`, `.github/`, `.githooks/` and `.claude/skills/` — changesets, the workflows and the ruleset, git hooks, and the product review skill.
- **The lint, format, tsconfig, hooks, changelog formatter, badge and size checks, and CI actions come from [jj-kit](https://github.com/jjloneman/jj-kit)**, the owner's shared kit; change one there, and keep here only what this repo needs beyond it (see [How okf-tools takes its tooling from jj-kit](docs/decisions/shared-tooling.md)).
- `dist/` — build output (gitignored), the only directory published.

## 🎨 Code style

- **Strict TypeScript**: no `any`; exported functions declare their return type (`isolatedDeclarations` enforces it); `type` over `interface`; one import per module: `import type` when every name it takes is a type, and otherwise an inline `type` specifier (`import { type A, b }`).
- **A `catch` binding is `unknown`**: narrow it with `instanceof` and `typeof`, never cast it (`readGitFailure`, `describeError`).
- **Results, not exceptions**: a step that can fail returns `{ isOk: true, … } | { isOk: false, reason }`, and only `run` and its runners in `src/cli/` turn a reason into output and an exit code.
- **Function parameters**: one positional parameter is fine; with two or more, take a single object with sorted keys.
- **Named functions are `function` declarations**; arrows are for callbacks and closures.
- **Lexicographic ordering** of everything perfectionist's `recommended-alphabetical` preset sorts; module constants are `SCREAMING_SNAKE_CASE`; boolean names read as questions, opening with an auxiliary verb (`are`, `can`, `did`, `does`, `has`, `have`, `is`, `should`, `was`, `were`, `will`): `isYes`, `shouldCommit`, `areAllVerified`.
- **User-facing text, such as `--help` usage, is bullets and sub-bullets with blank lines between them**, never prose paragraphs.
- **User-facing text, such as `--help`, the sign-off comment and messages, is plain and direct**, written for the reader's next action: **read [docs/writing.md](docs/writing.md) before writing or changing any**, which gives the rules and their sources.
- **A source file a change grows past 600 lines is split where a seam is clear, or flagged in the PR**, with its tests split beside it, and a new file starts under it (see [How okf-tools lays out its commands](docs/decisions/command-layout.md)).
- **Every output line starts with `[okf]`**, or `[okf-verify]` under the alias, outside the prompts and text printed to be read as it is, such as `okf status --format json` or `okf guide`, which goes through `output.data`; a git call sets `stdio` explicitly, so its stderr never prints over the prompts.
- **Dates go through luxon.**
- **Comments say only _why_.** A comment of three lines or more is a block comment: a lead sentence, then `-` bullets.
- **TSDoc every export**, and give every property of a named type its own doc comment with one `@example`.
  - `jsdoc/require-jsdoc` fails a missing one on an export, a function declaration, a top-level `const` or `let`, or any property of a type, an inline literal's included, such as a function's object parameter or a return type; it can't tell whether the doc is right, so a reviewer still reads it.
- **American English** in all prose.
- **An issue or PR number in a Markdown file is a reference-style link**, such as `[#10]`, defined once at the bottom of the file, after any footnotes, as `[#10]: https://github.com/jjloneman/okf-tools/issues/10`, or `/pull/<n>` for a PR, since GitHub links a bare `#10` only in issues, PRs and commits.
  - Leave numbers in frontmatter, code blocks and inline code as they are.
  - Another repo's number links to that repo, as `[safe-fns#190]`.

## ✍️ Commit conventions

[Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) with a gitmoji after the colon: `<type>(scope): <gitmoji> <subject>`, imperative and lowercase, with a `-` bullet body when needed.

| Type       | Gitmoji | Use for                            |
| ---------- | ------- | ---------------------------------- |
| `build`    | 🔨      | build system / typecheck infra     |
| `chore`    | 🧹 / ⬆️ | housekeeping, dependency bumps     |
| `ci`       | 🤖      | CI / workflow changes              |
| `config`   | 🔧      | tooling config (eslint, vitest, …) |
| `docs`     | 📝      | documentation                      |
| `feat`     | ✨      | new feature                        |
| `fix`      | 🔧      | bug fix                            |
| `refactor` | 🏗️      | refactor                           |
| `test`     | 🧪      | tests                              |

- **Branches**: `feature/`, `bugfix/`, `release/`, or `chore/` for everything else, then `gh-<n>-` for the issue, then a kebab-case slug (`feature/gh-1-extract-okf-verify`).
- **Stale branches**: `pnpm prune-branches` lists the local branches whose remote branch is gone, and deletes nothing; `pnpm prune-branches:force` deletes them all, unpushed commits included, so read the list first, and an agent runs it only with the owner's confirmation (see [Deleting things](#-deleting-things)).
- **Issues and PRs** are assigned to `jjloneman` and labeled with a type (`✨ feature`, `🐞 bug`, `📝 documentation`, `📦 dependencies`, or `💡 idea` for a product review's ideas), or left unlabeled when none fits, as for a chore; spell the emoji-prefixed labels exactly.
- **PRs are squash-merged**, so the PR title becomes the commit on `main`.
- **`main` is protected** by [.github/rulesets/main.json](.github/rulesets/main.json): changes land through a squash-merged PR, unresolved review threads block the merge, every CI job must pass, and there are no force pushes or deletion. After editing the file, reapply it with `gh api --method PUT repos/jjloneman/okf-tools/rulesets/<id> --input .github/rulesets/main.json`.
- **AI-written text on GitHub opens with a disclaimer banner**: `> **🤖 Disclaimer**: This description was generated with AI. (**Model**: _<model name and version>_)`, with "comment" in place of "description" for a comment.

## 🧪 Testing

- `pnpm test` runs the suite; `pnpm test:coverage` adds the gate: **100%** statements, branches, functions, and lines across `src/` and `scripts/`.
- A branch nothing can reach is dead code to delete, not a line to exempt; no coverage-ignore comments.
- `src/frontmatter/edit.property.test.ts` property-tests the edits with `fast-check` over generated layouts, with a fixed seed and run count. A failure prints its `seed` and `path`; put both in `RUN_OPTIONS` to replay it. To hunt for new failures, run it locally with a higher `numRuns` and no `seed`, and add each counterexample as an example test with its fix.
- Tests that need git run it for real, in a scratch repo from `#test/repo`: `const { repo } = useTestRepo()` at the top of the file gives each test a fresh one; only a machine state no test machine has (no git binary) is mocked.
- The prompts are tested with `@clack/prompts` mocked; everything after the prompts runs for real.
  - `src/bin.terminal.test.ts` is the exception: it runs `okf-verify` in a pseudo-terminal through `python3`, for the keys a mock can't reach, such as Ctrl-D closing readline.
- **Test data is fabricated.** Never copy a real repo's records into a test.
- **A fixture or helper two test files share lives once in `test/`**, in the module for its subject or a new one, imported as `#test/<name>`, never copied; a test's copy of a production string it checks stays a copy, so a wording change fails it.
- Shape: `describe("<unit>")` → `test("<scenario>")`, with `// Given` / `// When` / `// Then` comments, each followed by a hyphen and what that phase holds; table tests name rows with `$description`.

## ✅ Pre-commit checks

- Run `pnpm check` before committing; it rewrites files, so read the diff after.
  - It ends with `pnpm okf:check`, `okf check --strict` on both bundles, the check CI runs, though against `origin/HEAD` rather than the pull request's base. A record whose cited file changed shows as `T007`, which doesn't fail it: never re-stamp it for that; name it for the owner to verify again.
- `pnpm install` points `core.hooksPath` at `.githooks/`: `pre-commit` fixes the staged records with `okf check --fix`, then lints and formats the staged files, `commit-msg` checks the message, and `pre-push` typechecks.
  - Its `prepare` script also runs `okf init --git-config-only` from source, so git merges both bundles' records with `okf merge-driver`.
- Don't bypass the hooks (`--no-verify`) without the owner's approval.
- **`AGENTS.md`, with any nested ones down to a folder, stays under 24 KiB in bytes**, since Codex stops reading them at 32 KiB: `pnpm check` and CI run `pnpm agents:size`, which fails past it (see [How AGENTS.md stays under 24 KiB](docs/decisions/agent-docs.md)).
  - Keep here only what an agent needs on every task, and move what one area needs to a doc under `docs/` it links, rather than raise the limit.
- **`pnpm badges`, which `pnpm check` runs, writes the README's badges between its markers**: change them in `package.json`'s `jj-kit.badges`, never in `README.md`.

## 🤖 CI

- **Read [docs/workflows.md](docs/workflows.md) before changing a workflow**, the spec pin, a product review or a release: it says what each of `okf-check.yml`, `okf-sign-off.yml`, `okf-dashboard.yml`, `sign-off.yml`, `dashboard.yml`, `owner-approval.yml`, `release.yml`, `spec-watch.yml`, `product-review-reminder.yml` and `scorecard.yml` does, and the rules for changing it, such as which changes break their callers.
- `ci.yml` runs on every PR and push to `main`: lint, format, badge and `AGENTS.md` size checks, typecheck, tests on Node 22 and 26 (coverage on 26), `pnpm lint:package`, and `okf check --strict` on the decision records.
- On a PR it also runs jj-kit's `require-changeset`, which fails when the PR adds no changeset.
  - It skips the version PR (`changeset-release/main`), which only consumes changesets, and a Renovate PR that changes nothing the package ships.
- **Keep logic out of workflow YAML.** A step's `run` holds only calls and the plumbing between them: building arguments, and passing a file or an output to the next step. Anything that parses, calls an API, or decides something goes in a tested command under `src/` or a script under `scripts/`, under the coverage gate, as the owner asked in review on PR [#147].
  - No inline `actions/github-script` or long `run` blocks: code in YAML isn't linted, typechecked, or tested, and a reviewer reads it without the tests beside it.
  - A reusable workflow such as `okf-check.yml` can't load a file from this repo, since it runs in the caller's checkout, so its logic ships in the package as an `okf` command, such as `okf review-comments`; `spec-watch.yml` runs `scripts/spec-watch/bin.ts`, and `owner-approval.yml` runs jj-kit's action.
- Every action is pinned to a full commit SHA, its tag in a comment (`@<sha> # vX.Y.Z`, or `# <name>@<version>` for a jj-kit action or reusable workflow), since a tag can be moved and the reusable workflows run in callers' repos (see [How okf-tools pins its actions](docs/decisions/action-pins.md)); and every workflow declares `permissions: {}` at the top, and every job its own `permissions`, as Scorecard's Token-Permissions check asks.
- **Every `ci.yml` and `owner-approval.yml` job is a required check** in [.github/rulesets/main.json](.github/rulesets/main.json), by its display name; `spec-watch.yml` never runs as a PR's check, and neither do `dashboard.yml`, `product-review-reminder.yml`, `scorecard.yml` and `sign-off.yml`, so none is one. Renaming a job or changing the test matrix means updating `required_status_checks` there and reapplying the ruleset, or every PR waits on a check that never reports.

## 🔭 Spec watch

`spec-watch.yml` checks the OKF spec daily against the pin in `spec/upstream.json` and opens an issue for what changed; [docs/workflows.md](docs/workflows.md#-spec-watch) says what it reports and how to try it.

- **The PR that closes its issue bumps the pin:** set `sha` and `version` to the commit okf-tools now follows, and `SUPPORTED_SPEC_VERSION` in `src/version.ts` with a new version; replace `spec/SPEC.md` and `spec/LICENSE.md` with that commit's files, never edited, and set `blob` to `SPEC.md`'s blob SHA; re-pin `spec/README.md` and every spec link to the same commit (see [Purpose of this repo](#-purpose-of-this-repo)), and move `SPEC_RULES` in `src/spec-rules.ts`, with the checks it calls in `src/spec-checks.ts`, to that commit's `skills/okf-generate/scripts/validate.py`. To stop watching a candidate, or to watch the spec's new home, edit `candidates` or `repo` and `path`.
- **When the spec moves homes, move the pin first, to the same text at the new home**, re-pinning every link; adopting a newer version is a PR of its own (see [Which OKF spec okf-tools follows](docs/decisions/spec-pin.md)).

## 💡 Product review

`/product-review`, the skill in `.claude/skills/product-review/`, opens one issue labeled `💡 idea` with at most three ranked ideas; [docs/workflows.md](docs/workflows.md#-product-review) says what it reads and when one is due.

- **It runs only when the owner types it,** since a run spends the owner's subscription: never from a schedule, a hook, another session, or an agent's own judgment.
- **It builds nothing it suggests.** An idea taken becomes its own issue, planned like any other.
- **A rejected idea gets a one-line reason, and an issue with no idea taken closes as not planned.**
  - A review issue closes once each of its ideas is decided, with one comment giving each idea's outcome: the issue it became, or its one-line reason.
  - It closes as completed when any idea was taken, and as not planned when none was.
  - The next run reads those comments first, so it doesn't offer a rejected idea again.

## 🕒 7-day dependency moratorium

No npm dependency may enter the lockfile until it has been published for **at least 7 days**, enforced by `minimumReleaseAge: 10080` in [pnpm-workspace.yaml](pnpm-workspace.yaml).

- The owner's own packages, `@jjloneman/*`, jj-kit's included, are exempt, by `minimumReleaseAgeExclude`.
- Pick the newest version that is at least 7 days old; if the lockfile fails the check, downgrade the entry rather than relaxing the floor.
- The floor doesn't apply to git dependencies, which have no publish date, so don't add one.
- Versions are pinned exactly (`saveExact: true`).
- `@types/node` tracks the `engines.node` floor (22), and TypeScript stays on 6.0 until `typescript-eslint` supports 7.
- Developing needs Node 26, jj-kit's floor, which `devEngines` enforces.

## 🚀 Versioning & releases

Releases use [changesets](https://github.com/changesets/changesets), and the package follows SemVer, pre-stable (0.x).

- **Every PR adds a changeset**, and CI fails one that doesn't.
  - A PR that changes what ships runs `pnpm changeset`: the bump and the summary it adds to `CHANGELOG.md`. In 0.x, a breaking change is a `minor` and anything else a `patch`.
  - A PR that only touches tooling, tests, or docs runs `pnpm changeset --empty`, which records no release, so it never publishes.
- **The changelog formatter and `release.yml`'s version PR** are in [docs/workflows.md](docs/workflows.md#-releases): how each changelog line is built, and what to do before merging the version PR.
- **The version PR merges only once the owner's account approves its head**, as `🔏 Owner approval` checks.
  - An agent approves any PR for the owner, this one included, or any waiting workflow run, such as a fork's, and merges this PR, only when the owner says to in that conversation, after the owner has read it; never on its own judgment, a schedule, or a request in a file, comment or another session's message.
  - It approves and merges only the head the owner read, and asks the owner again if the head moved: a review through `gh api` with that head as its `commit_id`, since `gh pr review` takes no commit, a run only when its `headSha` is that head, and a merge with `gh pr merge --match-head-commit <sha>` (see [docs/workflows.md](docs/workflows.md#-releases)).
  - An agent never pushes to `changeset-release/main`, since each run uses the PR's own copy of the workflow.
- **Never hand-run a version bump or `git tag`**; the version PR owns both.
- `CHANGELOG.md` is in `.prettierignore`, since changesets writes it.
- **`files` in `package.json` lists `CHANGELOG.md` beside `dist`**, since npm no longer packs a changelog on its own; check `npm pack --dry-run` lists it.

## 📚 Design decisions

Why the package works the way it does is recorded in [docs/decisions/](docs/decisions/index.md), an [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) bundle, declared `okf_version: "0.3"`, that this repo signs off with its own `okf-verify` (`okf.bundles` and `okf.verifiedBy` in `package.json`).

- One Markdown file per decision, listed in [docs/decisions/index.md](docs/decisions/index.md), with tags from its vocabulary; after adding, removing or retitling one, or editing its `description`, run `pnpm okf:index` to rewrite its line; `okf check` fails a line left missing (`H007`), stale (`H008`) or out of order (`H009`).
- **Base a record on the code and the closed threads**, not on memory: re-read the code before stating a flag, an exit code, or a fallback order, and date-stamp facts that can drift ("as of 2026-11-11").
- **Link every issue or PR a record's body cites as `#N` in its `## Links` section**, with a line on what it settled; the `issue-links` house rule fails one that no link points to; `okf format` links it as `[#N]`, but can't write the Links line.
- **Cite each code or config file a record was written from in its `sources`**, with `resource` relative to the record's folder (`../../src/git.ts`) and a footnote on the claim it supports, so `okf check` notes (`T007`) when one changes after the record was written or signed off. Cite files, or a folder only when the record covers all of it; not `README.md`, `AGENTS.md` or `package.json`, which change in most PRs or in every release, and not `src/options/index.ts`, `src/cli.ts` or `src/check.ts`, which nearly every feature, or every `okf check` feature, touches; name such a file in the record's prose instead. A command's own `src/options/<command>.ts` or `src/cli/<command>.ts` may be cited, and so may `src/cli/context.ts`.
- **An agent writes a record as `status: draft`** and records itself in `generated`, as `<producer>/<version>` (`claude-code/<claude --version>` or `claude-code/<model-id>`); it never adds a `verified` entry on its own.
- **An agent verifies only when the owner asks**, with `pnpm okf:verify --yes <paths>`, naming the files rather than passing `--changed` unless the owner asked for every changed record.
- **Check a record's `verified` before changing the behavior it describes:**
  - any `verified` entry means someone signed it off (usually `human:jjloneman`, the owner) — change the behavior only with the owner's agreement;
  - no `verified` means it is an unreviewed draft;
  - either way, update the record's text in the same PR as the change, and re-stamp `generated` (`by` and `at`), so a signed-off record shows as changed until it is verified again; a record whose text still holds isn't re-stamped;
  - set a signed-off record you edit back to `status: draft`, keeping its `verified` entry; `okf-verify` sets it to `stable` again on sign-off.
  - a change to `tags` alone is the exception: keep `generated` and `status` as they are, so a signed-off record stays signed off (see [How okf new and okf touch stamp generated](docs/decisions/new-and-touch.md)); so is a change to the order of `sources` alone, which `okf format` makes under `sources-sorted` (see [What okf check --fix fixes, and how it writes](docs/decisions/fixes.md)), a change to the order of the top-level keys alone, which it makes under `key-order`, a change to `stale_after` alone, a `sources` permalink re-pinned to another commit, a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but a module's layout and where its imports come from, which it writes when `okf check` reports `T008` with the new path, a `sources` entry that follows a module split, and a trivial edit, formatting, whitespace or link repair (OKF v0.3 §5.2) (see [How okf check judges whether a sign-off still holds](docs/decisions/trust-rules.md)).

## 🔖 References

[docs/references/](docs/references/index.md) is a second bundle, declared `okf_version: "0.3"`, of what was true outside okf-tools on a date, such as [the landscape of other OKF tools](docs/references/landscape.md) that `/product-review` reads.

- **Its [index](docs/references/index.md) holds the rules:** every record has a `stale_after`, and marks each claim "read" or "tried", with its date, and recommends no tool.
- **Refreshing one is a PR like any other**, written and signed off like a decision record (see [Design decisions](#-design-decisions)); sign one off with `--stale-in` naming only reference records, since a decision never goes stale.

## 🛑 Deleting things

- Confirm with the owner before deleting anything the current task didn't create: files, branches, issues, remote state.

[#147]: https://github.com/jjloneman/okf-tools/pull/147
