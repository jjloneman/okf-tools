# 🤖 Workflows

What each GitHub Actions workflow in okf-tools does, and the rules for changing it, moved from [AGENTS.md](../AGENTS.md), which keeps the rules every change follows. Read it before changing a workflow, the spec pin, a product review or a release.

## 🤖 CI

- **`okf-check.yml` is a reusable workflow** that other repos call, pinned by commit SHA, to run `okf check` on their bundles (see the README's "In GitHub Actions").
  - It runs against the caller's checkout, so it sets up pnpm and Node itself rather than through jj-kit's `setup` action, which needs the caller's `packageManager` and lockfile.
  - Every action it uses, like every action in every workflow here, is pinned by full commit SHA with its tag in a comment, since a caller's run never reads this repo's settings (see [How okf-tools pins its actions](decisions/action-pins.md)).
  - `ci.yml`'s `okf` job calls it from this commit, so a change to it runs here first.
  - Its job's name is part of every caller's status check, `<caller's job> / 🩺 OKF check`, so renaming it breaks their required checks: treat it as a breaking change.
  - Its `💬 OKF review comments` job, for `review-comments: true`, is the one job that declares no `permissions`, so it takes the calling job's `contents: write` and `pull-requests: write`, which resolving a thread needs, and `statuses: write` under `sign-off-comment`; asking for them would fail every caller that doesn't grant them (see [How okf-check.yml posts drafts as review comments](decisions/review-comments.md)).
  - Its `sign-off-comment` input, off by default, passes `--sign-off-comment` to `okf review-comments`, which keeps one comment on the pull request listing its drafts and the `/okf verify` and `/okf leave-draft` lines to post, with a hidden line for each record ready to sign off that `okf-sign-off.yml` signs by, so a caller of that workflow turns it on, and posts the `OKF drafts` commit status on the head with `GITHUB_TOKEN`, which a ruleset requires from GitHub Actions to block the merge while drafts wait (see [How the OKF drafts status blocks a merge while drafts wait](decisions/drafts-status.md)); it needs `review-comments: true`, and a caller that pins an `okf-version` needs one that has the flag (see [How okf-check.yml keeps a sign-off comment on the pull request](decisions/sign-off-comment.md)).
  - Its `sign-off-checkbox` input, off by default, passes `--sign-off-checkbox` with `--sign-off-comment`, so the sign-off comment offers a checkbox that signs off every ready record when ticked in a web browser; it's for a caller whose `okf-sign-off.yml` has `checkbox: true` and whose `issue_comment` lists `edited` (see [How a record is signed off from GitHub](decisions/sign-off-from-github.md)).
  - Its `thread-replies` input, off by default, passes `--thread-replies` with `--sign-off-comment`, so each review comment also says to reply with its command in the thread; it's for a caller whose `okf-sign-off.yml` has `thread-replies: true` (see [How okf-sign-off.yml answers a reply in a review thread](decisions/thread-replies.md)).
- **`okf-sign-off.yml` is a reusable workflow** that signs a pull request's drafts off, or leaves them as drafts, for the person who asked, with `okf sign-off`, which commits through GitHub's API with a GitHub App's token, since a `GITHUB_TOKEN` commit starts no workflow (see the README's "Signing off from GitHub").
  - Each way to ask is an input, off by default: `manual`, a `workflow_dispatch` run, and `commands`, a new `/okf verify` or `/okf leave-draft` comment on a pull request's conversation, from `issue_comment`, which runs the default branch's copy of the caller; `checkbox`, a person's tick of the sign-off comment's checkbox, from `issue_comment` with `edited` in the caller's types, whose job `if` starts only for a person's edit of the bot's comment holding the marker and the ticked line, which a test checks against `sign-off-checkbox.ts`; and `thread-replies`, a `/okf verify` or `/okf leave-draft` reply in a draft's review thread, from `workflow_run` on the caller's relay workflow, since the reply's own run starts from the merge ref, which the environment refuses (see [How okf-sign-off.yml answers a reply in a review thread](decisions/thread-replies.md)).
  - It never checks the pull request out, and runs okf-tools from npm at a required `okf-version`, checked with `npm audit signatures`, so it never runs the branch's code, scripts or `.npmrc`; the workflow and `okf sign-off` change together, so a change to either that the other's released version can't run with is a breaking change.
  - The app's client ID and key are the `OKF_SIGN_OFF_CLIENT_ID` and `OKF_SIGN_OFF_PRIVATE_KEY` secrets of an environment that only the default branch may deploy to, named by the required `environment` input, so a run started from another branch, whose copy of the workflow anyone with write access can change, never gets them. The caller passes both by name, as required `secrets` (see the README's "Signing off from GitHub").
  - Its job grants `pull-requests: write` and `statuses: write` and passes its own `GITHUB_TOKEN` to `okf sign-off` as `OKF_ACTIONS_TOKEN`, used only by `/okf leave-draft` to edit the sign-off comment and post the `OKF drafts` status, so both stay `github-actions[bot]`'s; a caller that grants less fails before the job starts, so adding a permission is a breaking change.
  - `sign-off.yml` is this repo's caller, run from the Actions tab on `main`, by a `/okf verify` or `/okf leave-draft` comment, by a tick of the sign-off comment's checkbox, or by a run of `sign-off-relay.yml`, with the `okf-sign-off` environment; it isn't a required check, since it never runs as a pull request's check.
  - `sign-off-relay.yml` relays a review comment that opens with `/okf ` to `sign-off.yml`'s `workflow_run`. It runs from the merge ref, so it holds no secrets and asks for no permissions; it isn't a required check, and `sign-off.yml` names it by its `name`, which a test checks, so rename both together.
- **`owner-approval.yml` runs on every PR and every submitted or dismissed review**; its one job, `🔏 Owner approval`, fails the version PR until the owner's account approves its head, and skips every other PR, which counts as passing (see [Why the version PR waits for the owner's approval](decisions/version-pr-owner-approval.md)).
  - It runs `scripts/owner-approval/bin.ts` from the default branch, with no install, so the script that judges the PR is `main`'s; the workflow file itself comes from the PR.
  - Its job is a required check, but it runs only on PRs, never on `main`, so a PR that adds or renames a job in it reapplies the ruleset right after it merges, not once the job has reported on `main`.
- `release.yml` runs on every push to `main` (see below).
- `spec-watch.yml` runs daily and on demand, never on a PR (see [Spec watch](#-spec-watch)).
- `product-review-reminder.yml` runs weekly and on demand, never on a PR (see [Product review](#-product-review)).
- `scorecard.yml` runs OpenSSF Scorecard on pushes to `main` and weekly, never on a PR, so it isn't a required check, and publishes the score the README's badge shows; it may hold no `run` step, nor any action but those the publish API allows, and CodeQL runs beside it through GitHub's default setup, with no workflow file (see [How okf-tools scans its own security](decisions/security-scanning.md)).

## 🔭 Spec watch

The OKF spec has no releases or tags, so `spec-watch.yml` checks it daily against the pin in `spec/upstream.json`: the watched `repo`, the spec's `path`, the `sha` of the last commit to it that okf-tools follows, its `version`, and the `candidates` that may become its next home.

- **It reports:**
  - new commits to the spec, a changed `**Version …**` line, and a `(draft)` suffix gained or lost;
  - the spec's file going missing, and the repo archived, renamed or gone;
  - new lines that may announce a deprecation or a move, in the root README, the README in the spec's own folder, or the spec;
  - each repo such a line's paragraph links to that holds a spec with a version line, following each one's own README notices in turn, up to ten repos a run; a repo GitHub won't serve is skipped, and tried again next run;
  - repos the home's owner created since the pin's commit that hold a spec, from the owner's hundred newest, or any of those when the home is gone or the pin isn't among its last hundred commits;
  - the home's GitHub releases, and its tags that no release is published from;
  - open upstream PRs that touch the spec;
  - candidates that are public, and each one's spec version when it differs from the pin's.
- **It opens one issue per run**, titled with the short SHA of the newest commit to the spec, listing only what no earlier spec-watch issue reported, open or closed. Each issue records its findings' keys in a `<!-- spec-watch: … -->` marker, so keep that line when editing one.
- **It sends an ntfy push** to the topic in the `NTFY_TOPIC` Actions secret; without the secret it sends none. The topic is its only access control, so never echo it or write it in the repo.
- **Try it without writing anything:** run it from the Actions tab with `dry-run`, or locally with `GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=jjloneman/okf-tools SPEC_WATCH_DRY_RUN=true node scripts/spec-watch/bin.ts`. The `sha` input (`SPEC_WATCH_SHA` locally) compares against an older commit instead of the pin; without `dry-run` that opens a real issue, whose findings later runs count as reported.
- **GitHub disables a scheduled workflow after 60 days without repo activity**, and emails the owner first; re-enable it from the Actions tab.
- **The pin's own rules**, for the PR that bumps it and for a move to a new home, are in [AGENTS.md](../AGENTS.md#-spec-watch).

## 💡 Product review

`/product-review`, the skill in `.claude/skills/product-review/`, reads the README, the decision records, the changelog, this repo's issues, the spec's new issues and PRs, and the landscape record, then opens one issue labeled `💡 idea` with at most three ranked ideas and the ones it dropped.

- **`product-review-reminder.yml` says when one is due,** with an ntfy push to the `NTFY_TOPIC` topic (see [Spec watch](#-spec-watch)) every fourth Monday, counted in weeks since the Unix epoch.
  - Run it from the Actions tab to send one now, such as when GitHub skipped a scheduled run; without the secret it sends none.
  - GitHub disables it after 60 days without repo activity, like the spec watch; re-enable it from the Actions tab.
- **Revisit the four-weekly cadence after three reviews** (see [How product ideas are found and decided](decisions/product-review.md)).
- **The rules for a run and its ideas** are in [AGENTS.md](../AGENTS.md#-product-review).

## 🚀 Releases

- **Changelog lines are built by `@jjloneman/jj-kit-changesets-changelog`**, named by `changelog` in `.changeset/config.json`.
  - Each line takes the gitmoji and scope from the subject of the commit that added the changeset, which after a squash merge is the PR title: `- ✨ **okf-verify:** <summary> (<short hash>)`.
  - When that commit can't be read, such as a hash from before a squash, the line is the bare summary.
  - Developing needs Node 26, the floor of jj-kit's tools, which `devEngines` in `package.json` enforces for every `pnpm` script. `engines` stays at `>=22`, since the published package runs on any Node 22; CI's Node 22 job installs on Node 26, then runs Vitest under Node 22 directly.
  - A breaking change (`feat(cli)!: …`) gets a `**Breaking:**` tag after the scope, so a changeset's summary never writes it itself, or the line says it twice.
- **`release.yml`** keeps a rolling `chore(release): 🚀 version packages` PR open while changesets are pending, assigned to `jjloneman` and labeled `🚀 release`.
  - Its `📦 Plan and pack` job, with no write access, runs jj-kit's `pack-release`, which decides what the run does and, to publish, builds and packs the release; its `🦋 Version PR or publish` job runs `version-or-release` with the write access and the OIDC token.
  - Its CI runs are started by `github-actions[bot]`, so they wait for approval: approve them on the PR before merging, since `main` requires every check.
  - **It merges only once the owner's account approves its head with a review**, which `🔏 Owner approval` checks on each push and each review; approving its runs alone never satisfies it.
    - An agent approves the PR or its runs, and merges it, only when the owner says to in that conversation, after reading it (see [AGENTS.md](../AGENTS.md#-versioning--releases)).
    - Each push to it, such as when another changeset lands on `main`, needs a new approval of the new head.
    - The PR may still list a failing run of the check from before the review beside the passing one; `gh pr checks <n> --required` and `gh pr view <n> --json mergeStateStatus` say whether it can merge.
    - If the check still fails or shows as pending after an approval, such as when a run was dropped, or a review by someone outside the repo left a run waiting for approval as the newest one, approve that run or rerun the job.
    - A PR the owner opens by hand from `changeset-release/main` can never pass, since an author can't approve their own PR; only `release.yml` opens it.
    - It gates only the version PR: another PR that bumps `version` by hand publishes on merge without it, and AGENTS.md forbids that bump.
  - Squash-merging it bumps `package.json` and writes `CHANGELOG.md`.
  - The run on that merge publishes the pack the plan job built to npm and tags it.
- **Publishing uses npm trusted publishing** (OIDC), so no npm token exists; provenance is signed by the same identity.
  - The first version was published by hand, since trusted publishing can only be set up for a package that already exists.
