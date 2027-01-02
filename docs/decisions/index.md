---
okf_version: "0.3"
title: "Decisions"
description: okf-tools' design decisions, one record per decision, each saying what was chosen, why, and the options it rejected.
---

# Decisions

- [How a display name is shown beside a signer](display-names.md) - `okf.displayNames` maps an actor to a name, or null; a sign-off writes it into its event as `x-okf-display-name`, a renewal brings it in line with the map, and okf status, the sign-off comment, the dashboard and the GitHub sign-off show it escaped after the actor, never instead of it.
- [How a record is left as a draft from GitHub](leave-draft.md) - A /okf leave-draft comment on a pull request, answered by okf-sign-off.yml's commands input and okf sign-off, leaves a pull request's drafts as drafts for a signer who asked: once the same checks a sign-off runs pass, it writes left and the person's login on each record's line in the sign-off comment with the job's own GITHUB_TOKEN, then posts the ⏳ OKF drafts status, committing nothing; it refuses a record whose line names older text, showed after they asked, or that okf.drafts: block blocks; it's the only way to leave a draft from GitHub, since review threads went in 0.5.0.
- [How a record is signed off from GitHub](sign-off-from-github.md) - A run of the reusable okf-sign-off.yml workflow, from the Actions tab, a /okf verify comment on the pull request, or a tick of the sign-off comment's checkbox, signs a pull request's drafts off, and signs again a signed-off record the comment marks "verify again" for a cited file's change, for the person who asked, through okf sign-off, only when they have write access and a line in okf.signers on the default branch, and only for a record the sign-off comment lists at its text at the head, in a comment no one but the bot ever edited but to toggle its checkbox, and whose cited files haven't changed since the commit it was first listed at; it signs them off in memory with okf verify's refusals and commits through GitHub's API with a GitHub App's token, so CI runs on the commit, with no checkout, and okf-tools comes from npm, never the pull request's code.
- [How a record is signed off from the dashboard](dashboard-sign-off.md) - With `checkbox: true` on `okf-dashboard.yml`, off by default, a signer verifies a record by checking its box on the dashboard issue, and `okf sign-off --dashboard` puts every such sign-off on one pull request from `okf-sign-off/dashboard`, rebuilt as one commit on the default branch; every run judges each one again from that person's own edit in the issue's history, and takes off any whose record or cited files changed.
- [How a record's tags are laid out](tags-layout.md) - okf-tools recommends a block list for `tags`, one `- tag` per line, since Prettier rewraps a long one-line flow list; it reads every valid layout, and recommends block only for new and fixed records.
- [How AGENTS.md stays under 24 KiB](agent-docs.md) - AGENTS.md keeps only what an agent needs on every task, under 24 KiB in bytes with any nested AGENTS.md, which jj-kit's `jj-kit-agents-size` enforces in `pnpm check` and CI; the file layout moved word for word to docs/layout.md, and each workflow's details and rules to docs/workflows.md, each linked with when to read it.
- [How changelog lines are built](changelog-formatter.md) - Until 2026-12-10, `scripts/changelog.ts` prefixed each changeset's summary with the gitmoji and scope of the squash commit that added it, under changesets' own bump-type headings; jj-kit's `@jjloneman/jj-kit-changesets-changelog`, a port of it, does so now.
- [How many tags a record should have](tag-count.md) - Aim for 5 to 10 tags on a record, 10 at most, led by the words a reader would search for that the record doesn't use; the spec sets no number, `tags-count` defaults to this range, and the `recommended-tags` preset fails a record outside it.
- [How okf check judges whether a sign-off still holds](trust-rules.md) - `okf check` runs okf-tools' own `T` trust rules beside the spec rules: a draft is a notice unless `okf.drafts` says allow, warn or block, a sign-off counts only while current as OKF v0.3 defines it, a body or frontmatter changed since the base branch, beyond formatting, whitespace and link repair, under a sign-off the base already held that still counts is an error, and a file in the repo that a record's `sources` cite is noted, never failing `--strict`, when a commit outside the history of the record's re-stamps and sign-offs changed it beyond its layout and where its named imports come from, an action pin moved within its major version, a rename with no change but a module's layout and where its imports come from, or a module split the record's `sources` follow, and fails when it's gone, naming where git renamed it or a split moved its code; `--changed` reports only on what the branch changed.
- [How okf check numbers, ranks and reports its rules](check-rules.md) - `okf check` runs the spec rules on a pure engine, with upstream validate.py's codes and severities: an error where OKF v0.3's §11.1 breaks conformance or a frontmatter fence is a near miss or an anchor is set twice, a warning otherwise, and no finding for a key the spec doesn't define; it exits 1 on an error, or a warning under --strict, and annotates files in GitHub Actions.
- [How okf config lists and edits the config](config-command.md) - okf config list prints every setting, unchecked and escaped, and the file it came from; okf config displayNames set, set --none and remove edit one actor's entry after the config passes okf verify's checks, matching the actor composed, and write it through the one writer okf init uses, committing nothing; every other setting but skip takes verbs by its shape, add and remove for a list or signers and set for a value or a rule's level, each checked by reading the planned file back as okf verify does before it's written.
- [How okf dashboard lists the records to verify](dashboard.md) - `okf dashboard`, run by the reusable `okf-dashboard.yml` on a push to the default branch, keeps one GitHub issue listing every record there that no signer's sign-off covers, with why and what changed; the issue closes when the list empties and the same one reopens, an edit by anyone but the bot replaces it, and `okf init --dashboard` writes its caller.
- [How okf deprecate, --stale-in and --revoke write a record's lifecycle](lifecycle.md) - `okf deprecate` sets `status: deprecated` and a bundle-rooted `superseded_by`, re-stamping `generated`; `okf verify --stale-in` writes `stale_after` as the absolute UTC instant an ISO 8601 duration past the sign-off; and `okf verify --revoke` takes the signer's own sign-off out of named records, setting `stable`, or no `status`, back to `draft`.
- [How okf hook checks a record after Claude Code edits it](claude-hook.md) - `okf init --claude-hook`, off by default, adds `okf hook` to `.claude/settings.json` as a `PostToolUse` hook on `Edit` and `Write`; it runs `okf check`'s rules on the file the tool wrote when it's in a bundle, and shows the agent each error and warning but the draft notice as `additionalContext`, never blocking the edit.
- [How okf index keeps an index.md in step with its records](index-sync.md) - `okf index` rewrites each top-level list line that links to a record from its title and description, sorted by title within its run, adds missing records, drops gone ones, and keeps a tag index between markers; everything else in the file stays as written, and `--check` fails when an index differs.
- [How okf init writes the workflow callers](workflow-callers.md) - `okf init --workflows` writes `.github/workflows/okf-check-caller.yml`, `--sign-off-environment <name>` also `okf-sign-off-caller.yml`, and `--dashboard` `okf-dashboard-caller.yml`, files it owns whole, pinned to the commit the installed release was built from, which its build stamps into `dist/release.json`; every later `okf init` refreshes them, keeping the names, the check caller's triggers, the dashboard caller's branches and the `with:` inputs, and `--check` fails a caller that's missing, foreign, pinned to another release or out of date.
- [How okf leave-draft leaves drafts from a terminal](leave-draft-command.md) - okf leave-draft posts the /okf leave-draft comment on a pull request as the person, through the gh CLI they're signed in to, so okf-sign-off.yml answers it as it answers one typed on GitHub; it asks which drafts in the prompts, or takes all or paths with --yes under okf verify's rules, reads every list and head from GitHub before posting, and reads its own comment back with the run's reader, so what it posts is what the run leaves.
- [How okf merge-driver merges a record whose only conflict is its stamps](merge-driver.md) - `okf merge-driver`, a git merge driver `okf init` turns on through `.gitattributes` and each clone's git config, masks each run of sign-off stamp fields, merges the rest with git's own three-way merge, and keeps the stamps when both sides hold the same text, up to a trivial edit, and a `generated` that means the same, taking `status` from the side that signed it off, or a `draft` from either side once they revoked every sign-off, or else re-stamps the merge from the clock as `okf-tools/<version>`, a `stable` record, or one with no `status`, back to `status: draft`; a stub `okf mv --stub` left on one side stops the merge, and any other conflict keeps git's markers.
- [How okf migrate moves a bundle to OKF v0.3](migrate.md) - `okf migrate` declares v0.3 in the root `index.md`, fills a missing `title` and `description`, and rewrites each bare path that names a file only from the bundle root to the relative path v0.3 reads, by position; it never touches `generated` or `verified`, refuses a bundle whose paths are ambiguous, and is a dry run unless `--write`.
- [How okf migrate-names moves a signer's name out of their actor](migrate-names.md) - okf migrate-names rewrites every verified event's by from <scheme>:<id> (<name>) to the plain actor beside x-okf-display-name, keeping its at, adds the name to displayNames and drops it from verifiedBy and signers, leaving for the signer an actor written with two names, an event that already names another, or a record it can't edit; okf check and okf diff read the old form as its plain actor when they pair a sign-off across two copies, so the move signs off and re-stamps nothing.
- [How okf mv moves a record and fixes the links to it](mv.md) - `okf mv` moves a record within its bundle and rewrites every link to it, its own links when it changes folders, and its index line, all or nothing, keeping every record's `generated` and `status`, since each edit it makes is a link repair, and `--stub` leaves a short deprecated record at the old path.
- [How okf new and okf touch stamp generated](new-and-touch.md) - `okf new` writes a draft record's frontmatter and syncs its index, and `okf touch` re-stamps `generated` in place, both from the clock with no flag for the time; neither adds `verified` or commits, and each writes nothing when any part refuses; a change to `tags` alone, or to the order of `sources` or of the top-level keys alone, or a trivial edit such as a link repair, isn't re-stamped.
- [How okf status reports a bundle's trust state](status-report.md) - `okf status` lists every record under the first group that fits, changed, draft, never signed off, renew, stale, or settled, judged against the signer's sign-off; it writes nothing, exits `0` whatever it finds, and prints a versioned JSON shape for programs.
- [How okf verify asks for a missing display name](display-name-question.md) - An interactive okf verify whose signer has no okf.displayNames key asks once, after the checklist, with a suggested name from gh, package.json or git; the answer, or null for username only, is committed with the records, unless the config has other changes or can't be saved into.
- [How okf-check.yml keeps a sign-off comment on the pull request](sign-off-comment.md) - With `review-comments: true`, `okf review-comments` keeps one comment on a same-repo pull request's conversation, posted by the workflow's `GITHUB_TOKEN`, that opens with how many drafts there are to verify and who must verify them, lists each draft record, and each signed-off record to verify again since a file it cites changed, with where it stands and why one isn't verified, folds under the row of one verified before why it needs verifying again, and gives `/okf verify all` and `/okf leave-draft all` to post when `okf.signers` on the default branch names anyone, as of the commit it names, with a hidden line for each record ready to sign off that a sign-off from GitHub checks, trusted only while no one but the bot ever edited the comment but to toggle its checkbox, and replaced once someone did; it records a /okf leave-draft on the record's line, posts the ⏳ OKF drafts status with it, and is the only list of drafts on the conversation, since the review thread for each draft went in 0.5.0.
- [How okf-check.yml shows drafts on a pull request](review-comments.md) - Every draft record's `T001` is an annotation from the check job; with `review-comments: true`, on a same-repo pull request, `okf check --review-file`, which writes each `T001` and each `T007` for a committed change, and `okf review-comments` over `@octokit/core` also keep one sign-off comment on the conversation, with why each draft verified before needs verifying again folded under its row, and post the `⏳ OKF drafts` status, the comments job declaring `contents: read`, `pull-requests: write` and `statuses: write`, which every caller grants; the review thread it posted for each draft until 0.5.0, which the owner resolved to acknowledge it, is gone, replaced by `/okf leave-draft` and the status.
- [How okf-sign-off.yml answers a reply in a review thread](thread-replies.md) - With thread-replies: true, a /okf verify or /okf leave-draft reply in a draft's review thread signs off or leaves that thread's record: a caller's relay workflow on pull_request_review_comment, which holds no secrets, ends, and its workflow_run starts the default branch's okf-sign-off.yml, whose okf sign-off reads only what GitHub wrote of the relay's run, finds that person's new, unedited replies in okf-check's threads through GitHub's API, answers each in its thread, and reacts to it.
- [How okf-tools is distributed](distribution.md) - A public package on the npm registry, installed as an exact-pinned dev dependency; not a private package, GitHub Packages, a git dependency, or a global CLI.
- [How okf-tools lays out its commands](command-layout.md) - One `okf` binary takes the command as its first argument, starting with `okf verify`; `okf-verify` stays as an alias that runs `okf verify` and prints under its own name; each command's flags and its runner live in their own files, and a source file a change grows past 600 lines is split.
- [How okf-tools pins its actions](action-pins.md) - Every action and outside reusable workflow in every okf-tools workflow is pinned by full commit SHA with its tag in a comment, since okf-check.yml, okf-dashboard.yml and okf-sign-off.yml run in their callers' repos, where no lockfile of this repo applies; GitHub's workflow lockfile, which jj-kit adopted, was rejected, since its tool rewrites those SHA pins to tags.
- [How okf-tools scans its own security](security-scanning.md) - OpenSSF Scorecard runs through jj-kit's reusable Scorecard workflow, which `scorecard.yml` calls by a SHA pin on pushes to `main` and weekly, publishing its score for a shields.io badge in the README, and CodeQL runs through GitHub's default setup with no workflow file; neither is a required check, and the failing Scorecard checks are fixed in issues of their own or accepted, never traded for a score; a root `SECURITY.md` sends vulnerability reports to GitHub's private vulnerability reporting, turned on for the repo.
- [How okf-tools ships the spec it follows](vendored-spec.md) - okf-tools keeps a verbatim copy of the pinned OKF spec in `spec/SPEC.md`, with its Apache-2.0 license, ships it in the package, and prints it with `okf spec`, so an agent reads the exact text, by section, before it reasons about an OKF field; an offline test ties the copy to the pin's blob SHA.
- [How okf-tools takes its tooling from jj-kit](shared-tooling.md) - okf-tools' lint, format, tsconfig, git hooks, changelog formatter, README badges and `AGENTS.md` size check, and its CI setup, changeset check, release, owner approval and Scorecard workflow, come from the owner's shared jj-kit, as exact-pinned packages and SHA-pinned actions and workflow calls, keeping only what this repo needs beyond them; developing needs Node 26, while the published package and its Node 22 test job stay on Node 22.
- [How okf-tools words what people read](writing.md) - Text a person reads, such as --help, output lines, the sign-off comment and the README, follows the rules in docs/writing.md, each with the guideline it comes from, which AGENTS.md links with when to read it; the sign-off comment was reworded by them on 2026-12-12, with one verb, verify, a status heading, a reason on each row, and a box labeled with what it does.
- [How okf-verify writes and commits records](writes.md) - Edits only an allowlist of layouts, appending a new verified event and keeping earlier ones as history, on one line or as a block mapping as okf.style asks, never through a symlink; all or nothing; each record is re-read just before writing and the time re-stamped at confirmation, a commit git would refuse writes nothing, a failed write rolls back the others, the commit names only the verified files, and the config when it saves a display name asked for, and is unstaged if rejected, and it never pushes or skips hooks.
- [How product ideas are found and decided](product-review.md) - A `/product-review` skill, run only on the owner's go-ahead, opens one `💡 idea` issue of at most three ranked ideas; an ntfy push every fourth Monday says one is due, and a rejected idea gets a one-line reason, closing its issue as not planned when no idea was taken.
- [How Renovate updates okf-tools](renovate.md) - The owner's central Renovate runner updates okf-tools and merges its passing patch and minor updates by itself, and renovate.json5 holds only what this repo needs beyond its defaults: runtime dependencies, Prettier and the reusable workflows each get PRs apart from the weekly one, and the versions that follow something else move by hand.
- [How the logo and the social preview are designed](logo.md) - The logo is a green tile holding two lines of text and a check as the record's last line, drawn as four flat shapes on a 32-unit grid with every pair at 3:1 or better; the social preview is a dark 1280 by 640 card with the tile, the name and a tagline.
- [How the OKF drafts status blocks a merge while drafts wait](drafts-status.md) - With review-comments: true, okf review-comments posts a ⏳ OKF drafts commit status on the pull request's head with the workflow's GITHUB_TOKEN, failure while a draft the pull request changes waits to be verified or left with /okf leave-draft, success once none does, and error when the run couldn't count, so a ruleset that requires it from GitHub Actions blocks the merge while drafts wait; /okf leave-draft posts it too, once its edit to the sign-off comment reads back with nothing waiting.
- [How the repo's own checks catch problems before CI](tooling.md) - Every test but the linear-time ones gets a 20-second timeout, three times the slowest measured under two coverage runs at once; vitest's forks pool is set by name; every ci.yml job with steps of its own sets timeout-minutes; pnpm check ends with okf check --strict on both bundles, as CI runs it; and eslint-plugin-jsdoc's require-jsdoc fails a missing doc comment on an export, a function declaration, a top-level const or let, or any property of a type, inline literals included.
- [What `--yes` verifies, and how it exits](yes-selection.md) - `--yes` needs an explicit selection, `--changed` or record paths, never both and never neither; it skips records already verified and committed, and exits `0` worked, `1` failed, `2` nothing to verify.
- [What `okf guide` prints, and where the agent rules are written](guide.md) - `okf guide` prints the record rules, each command with when an agent may run it, and the skills `okf init` installs, as unprefixed Markdown from the installed version; the rules are written in full once, in `src/guide.ts`, and the short `okf init` block, the README and `okf verify --help` point at the guide.
- [What `okf init` writes, and how it keeps the agent block current](init.md) - `okf init` writes the okf config, in `okf.config.json` or the `okf` key of `package.json`, a block of agent rules between two marker lines in `AGENTS.md`, rewriting only the text between them, the okf skills in `.claude/skills`, marked `.gitattributes` lines for the merge driver, and under `--claude-hook` the `okf hook` entry in `.claude/settings.json`, then sets the driver in the clone's git config; malformed markers, skills it didn't write and another driver's lines are refused, a part `okf.skip` lists is left out, `--check` fails when any of them is missing or stale, and `--list` reports every part okf-tools offers, with the next step for each one missing.
- [What a re-verification shows as changed](sign-off-diff.md) - The diff from the newest commit that set the signer's current `verified.at` in a record not generated again after it, followed back across the record's moves, to the record on disk; with no such commit, no sign-off, or a move from a record that can't be told, the whole record; shown before the interactive confirm and by `okf diff`.
- [What a record counts as changed against](base-ref.md) - The branch diff against `origin/HEAD`, else `origin/main`, else the local `main`, plus whatever `git status` reports, untracked files included; if the diff can't be read, uncommitted changes alone.
- [What okf check --fix fixes, and how it writes](fixes.md) - `okf check --fix`, also `okf format`, fixes only the findings with one obvious fix, sorted tags, a block tags list, sorted sources, key order, index lines, unlinked issues, unquoted values, unsorted link definitions and a source git renamed with no change, moving text by position under verify's guards; it never changes what generated or verified say, only how they're quoted, refuses what it can't move safely, and commits nothing.
- [What the library accepts, and how it refuses](library.md) - `verifyRecord` refuses an `at` that isn't an RFC 3339 date and time with seconds and a zone; a refusal carries a `kind` to switch on; the frontmatter checks are exported; a summary's `writtenStatus` tells an absent status from one OKF doesn't define; and `signOffRecord` is the sign-off `okf verify` makes.
- [Where okf-tools reads its settings: okf.config.json or package.json](config-file.md) - A repo keeps its okf settings in okf.config.json, JSON with comments with a shipped JSON Schema, or in the okf key of package.json, never both; every reader, local and on GitHub, resolves the two files' states through one function, and okf init writes whichever the repo uses.
- [Which actors can sign a record](actor.md) - `okf.verifiedBy`, `--by` and each `okf.signers` actor must be an OKF actor, `<scheme>:<id>` or `<producer>/<version>`, with an id in any script, spaces and punctuation included, but no control character or bidirectional override, nor, typed for a signer, a name after it; it's written quoted and composed (NFC), and there is no default.
- [Which files in a bundle are records](bundle-contents.md) - A record is what OKF v0.3 §3.2 calls a concept: an `.md` file at any depth under a configured bundle whose frontmatter has a non-empty `type`, other than `index.md` and `log.md` at every level, anything under a name starting with `.`, and the paths `okf.exclude` matches; a bundle inside another counts each record once, and a symlink to a folder is never followed.
- [Which house rules okf check runs, and how a repo turns them on](house-rules.md) - `okf check` runs okf-tools' own `H` rules on conventions the spec leaves open, tags, key order, index lines, uncited or unsorted sources, wikilinks, unlinked issues, unquoted values, unsorted link definitions and records that need a sign-off but aren't drafts, each off until `okf.rules` names it at `warn` or `error`, as ESLint takes rules, or a preset, `recommended` or `recommended-tags`, turns it on; a convention upstream's validate.py checks, such as a footnote with no source or a broken link, is a spec rule instead.
- [Which OKF spec okf-tools follows](spec-pin.md) - okf-tools follows the spec at its home, `open-knowledge-format/open-knowledge-format`, pinned in `spec/upstream.json` to the v0.3 text at `527e81a`; every spec link points to the pin, and `okf migrate` moves a v0.1 or v0.2 bundle to it.
- [Which repo files a decision record cites in sources](record-sources.md) - Each decision record cites in sources the code and config files it was written from, relative to its folder, so okf check's T007 notes when one changes; files every release or most features touch, package.json, src/options/index.ts, src/cli.ts, src/check.ts, README.md and AGENTS.md, are left out.
- [Which skills okf-tools ships, and how okf init installs them](skills.md) - `okf init` installs three Agent Skills in `.claude/skills`, okf-record, okf-review and okf-architecture, written whole from the installed version; they cover the trust workflow and point at upstream's okf-generate for content, never write `verified`, and stamp only through the CLI.
- [Who owns the spec rules `okf check` runs](spec-rules.md) - okf-tools builds the spec rules into `okf check` itself, on the frontmatter reader `okf verify` uses; a trial of okfit, okf-lint and okf-kit on a fabricated bundle rejected adopting any of them, and adopting one is revisited if v0.3 grows the spec rules well past what okf-tools reads.
- [Who verifies a record](who-verifies.md) - Verification is the person's call, but not only a terminal prompt may record it; an agent verifies with `--yes` when the person asks, naming the files and signing as the person.
- [Why every PR adds a changeset](changeset-every-pr.md) - CI's required `🦋 Changeset` check fails a PR without one; a PR that ships nothing adds `pnpm changeset --empty`, and the version PR, which is exempt, has its CI run approved by hand before it merges.
- [Why the version PR waits for the owner's approval](version-pr-owner-approval.md) - A required `🔏 Owner approval` job, in its own `owner-approval.yml`, fails the version PR until the owner's account, matched by user ID, approves its current head, rerun on each review; its verdict comes from jj-kit's `owner-approval` action, pinned by commit SHA and run with no checkout, every other PR skips it, and an agent approves any PR or run, or merges the version PR, only when the owner says to after reading it, and only the head they read.

# About this bundle

This directory is an [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) bundle, declared `okf_version: "0.3"`, of okf-tools' design decisions — one Markdown file per decision, listed above as `- [Title](file.md) - one-line description`, sorted by title, ignoring case. `pnpm okf:index` rewrites those lines from each record's frontmatter.

Each decision opens with YAML frontmatter:

```yaml
---
type: Decision
title: Who verifies a record
description: Verification is the person's call; an agent verifies only when asked.
tags:
  - actors
  - agents
  - cli
  - selection
  - verification
sources:
  - id: guide
    resource: ../../src/guide.ts
    title: src/guide.ts, the okf guide text and record rules
  - id: okf-spec
    resource: https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md
    title: Open Knowledge Format specification
status: stable
generated: { by: <agent>/<model-id>, at: 2026-11-11T12:00:00Z }
verified: { by: human:jjloneman, at: 2026-11-12T09:00:00Z }
---
```

- **`type`** — always `Decision`.
- **`tags`** — the subjects the decision covers and the words a reader would search for, 5 to 10 of them, which `okf check` enforces (see [How many tags a record should have](tag-count.md)), from the vocabulary below, as a block list right after `description`, one `- tag` per line (see [How a record's tags are laid out](tags-layout.md)).
  - Lowercase kebab-case, sorted alphabetically.
  - Add a tag to the vocabulary before using it.
- **`sources`** — what a decision rests on: each repo file it was written from, relative to the record's folder (`../../src/git.ts`), so `okf check` warns when one changes, leaving out the files AGENTS.md names, such as `package.json`; and any outside material, such as a spec or a tool's docs.
  - The body cites each one with a footnote keyed to its `id`.
- **`status`** — the decision's lifecycle:
  - `draft` — proposed, not yet settled.
  - `stable` — in force (the default when `status` is absent).
  - `deprecated` — superseded; kept for links and history.
- **`generated`** — who or what wrote the current text, and when.
  - `by` is an actor: `<producer>/<version>` for an agent, `human:<id>` for a person.
- **`verified`** — who has reviewed the decision, and when.
  - Absent means unreviewed.
  - `human:jjloneman` at or after `generated.at` means the repo owner signed off on the current text — treat it as settled while it's current (§5.3), and change it only with their agreement.
  - It's added by `pnpm okf:verify`, this repo's own `okf-verify` run from source.

## Tag vocabulary

- `accessibility` — Contrast and legibility, such as WCAG ratios.
- `actors` — Who can sign or write a record: OKF actor strings such as `human:<id>`.
- `agent-docs` — This repo's own instructions for agents, `AGENTS.md`, and the docs it links.
- `agents` — How coding agents use the tool.
- `aliases` — Other names a command runs under, such as `okf-verify`.
- `api` — The library's exported functions and types.
- `approvals` — Who must approve a pull request before it merges, and who may approve it for the owner.
- `attested-computations` — OKF v0.3's Attested Computation concepts (§10), and how the tool checks them.
- `auto-merge` — Which pull requests merge with no person merging them.
- `branches` — Which branch a change is judged against.
- `branding` — How the project looks: its logo, colors and type.
- `bundles` — What a bundle holds, and which of its files are records.
- `case-sensitivity` — Paths that differ only in case or Unicode form.
- `change-detection` — How the tool decides which records changed.
- `changelog` — How `CHANGELOG.md` lines are built.
- `changesets` — Changeset files and the `changeset` commands.
- `checks` — The rules `okf check` runs, and who owns them.
- `ci` — CI jobs and required checks.
- `claude-code` — Claude Code, where the installed skills are found, and the hook `okf init` adds.
- `cli` — The command line: flags, selections, and output.
- `code-scanning` — Code scanning: CodeQL, and the SARIF results other tools upload to the Security tab.
- `commands` — How the tool's commands are laid out and named.
- `comments` — Comments on a pull request: the sign-off comment okf-check keeps, and the commands a person posts.
- `commits` — The git commits the tool or the release flow makes.
- `config` — The okf config, in `okf.config.json` or the `okf` key of `package.json`.
- `copilot` — GitHub Copilot's instruction file.
- `dependencies` — How consumers depend on the package.
- `dependency-updates` — Moving this repo's own dependencies and pins to newer versions.
- `deprecation` — Retiring a record as `status: deprecated`, and what replaces it.
- `distribution` — How the package is published and installed.
- `dry-run` — `--dry-run`, which prints what a command would write as diffs and writes nothing.
- `encoding` — How record bytes are read and written, such as UTF-8 and line endings.
- `eslint` — ESLint, whose rule config the house rules follow.
- `exit-codes` — What each exit code means.
- `file-size` — How long or large a file may grow before it's split.
- `formatting` — How formatters such as Prettier treat records.
- `frontmatter` — What the tool reads from and writes into a record's frontmatter.
- `generated` — A record's `generated` field, and who stamps it.
- `git` — How the tool reads and changes the repo through git.
- `gitattributes` — The `.gitattributes` lines `okf init` writes.
- `github-actions` — Workflows and how their runs are approved.
- `gitmoji` — The gitmoji in commit subjects and changelog lines.
- `globs` — Glob patterns, such as `okf.exclude`'s.
- `guidance` — What `okf guide` prints for agents, and where its text comes from.
- `help` — Usage text and `--help`.
- `history` — What a record's git history says about its sign-offs.
- `hooks` — Hooks an agent or a tool runs okf through, such as Claude Code's.
- `ideas` — Product ideas, and how each is decided.
- `index` — How a bundle's `index.md` lists its records and tags.
- `instructions` — The block of agent rules `okf init` keeps in a repo's instruction files.
- `interactive` — The prompts a person answers in a terminal.
- `issues` — GitHub issues the tool or its workflows open and close.
- `jj-kit` — The owner's shared kit, which this repo's lint, format, tsconfig, hooks, changelog formatter and CI actions come from.
- `json` — Output for programs to read, and how its shape is versioned.
- `keywords` — The words a record is found by.
- `landscape` — Other OKF tools, and how okf-tools compares.
- `links` — How docs and records link to the spec and to each other.
- `logo` — The project's logo, also the sign-off app's avatar.
- `markdown` — How the tool reads a record's Markdown body: where its code and link reference definitions start, as CommonMark reads them.
- `merges` — How the tool merges two branches' versions of a record.
- `node` — Node.js versions and features the tool relies on.
- `npm` — The npm registry and package metadata.
- `ntfy` — Push notifications sent through ntfy.
- `okf-check` — `okf check`, its rules and its exit codes.
- `okf-dashboard` — `okf dashboard`.
- `okf-deprecate` — `okf deprecate`.
- `okf-diff` — `okf diff`.
- `okf-format` — `okf format`, the same as `okf check --fix`.
- `okf-guide` — `okf guide`.
- `okf-hook` — `okf hook`.
- `okf-index` — `okf index`.
- `okf-init` — `okf init`.
- `okf-merge-driver` — `okf merge-driver`.
- `okf-migrate` — `okf migrate`.
- `okf-migrate-names` — `okf migrate-names`.
- `okf-mv` — `okf mv`.
- `okf-new` — `okf new`.
- `okf-review-comments` — `okf review-comments`.
- `okf-sign-off` — `okf sign-off`, and the GitHub App whose token commits its sign-offs.
- `okf-spec` — `okf spec`.
- `okf-status` — `okf status`.
- `okf-tags` — `okf tags`.
- `okf-touch` — `okf touch`.
- `okf-verify` — `okf verify`, also run as `okf-verify`.
- `output` — What the tool prints, and its `[okf]` prefix.
- `package-json` — How the tool reads and writes `package.json`.
- `paths` — How record paths are resolved and matched.
- `permissions` — The `GITHUB_TOKEN` permissions each workflow and job grants.
- `pinning` — Pinning the spec to one commit.
- `prettier` — Prettier, and keeping records stable under it.
- `pull-requests` — What every pull request must carry.
- `readme` — The README: what it shows first and how it's laid out.
- `refusals` — When the tool refuses a record or a value, and how it says so.
- `releases` — Versioning and publishing.
- `roadmap` — How ideas for the package are found, ranked, and decided.
- `rollback` — Undoing a partial write.
- `rulesets` — The branch rules that protect `main`.
- `safety` — Guards against half-written records or unintended commits.
- `scorecard` — OpenSSF Scorecard, its checks and its README badge.
- `scripts` — Repo scripts that are tested but never published.
- `search` — How a reader or an agent finds a record, such as with `grep`.
- `security` — How the repo is scanned for vulnerabilities, graded on its supply-chain practices, and told of a vulnerability.
- `security-policy` — `SECURITY.md` and private vulnerability reporting: how a vulnerability is reported, and what's supported.
- `selection` — Which records a run acts on.
- `skills` — The Agent Skills `okf init` installs, and what each may do.
- `social-preview` — The card GitHub shows when the repo's link is shared.
- `sources` — A record's `sources`, and what they cite.
- `spec` — Which OKF spec text the tool follows.
- `spec-watch` — How the tool watches the upstream spec for changes.
- `staleness` — When a record goes stale, from its `stale_after`.
- `startup` — What a command loads before it runs, and how long that takes.
- `status` — A record's `status` lifecycle: `draft`, `stable`, `deprecated`.
- `style-guide` — The rules a piece of writing or code follows.
- `symlinks` — How the tool treats symbolic links in and out of a bundle.
- `tags` — How a record's `tags` are written and read.
- `testing` — How the repo's own tests run, such as their timeout.
- `timestamps` — How `generated.at` and `verified.at` are written and compared.
- `trust-tiers` — OKF v0.3's trust tiers, and how a record's are calculated.
- `tsdoc` — The repo's doc comments, and the lint that requires them.
- `typescript` — TypeScript features and type stripping.
- `upstream` — The OKF spec's repositories and where it lives.
- `validation` — How the tool checks values before using them.
- `verification` — Who signs a record off, and what that means.
- `version-pr` — The rolling version PR that `release.yml` keeps open.
- `wording` — How text a person reads is worded, by the rules in `docs/writing.md`.
- `yaml` — How YAML is parsed and what it reads back.
