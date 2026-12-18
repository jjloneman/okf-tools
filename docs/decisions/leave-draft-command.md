---
type: Decision
title: "How okf leave-draft leaves drafts from a terminal"
description: "okf leave-draft posts the /okf leave-draft comment on a pull request as the person, through the gh CLI they're signed in to, so okf-sign-off.yml answers it as it answers one typed on GitHub; it asks which drafts in the prompts, or takes all or paths with --yes under okf verify's rules, reads every list and head from GitHub before posting, and reads its own comment back with the run's reader, so what it posts is what the run leaves."
tags:
  - agents
  - cli
  - comments
  - interactive
  - pull-requests
  - refusals
  - selection
  - verification
sources:
  - id: cli-leave-draft
    resource: ../../src/cli/leave-draft.ts
    title: src/cli/leave-draft.ts, the command's runner and prompts
  - id: gh
    resource: ../../src/gh.ts
    title: src/gh.ts, which runs gh
  - id: leave-draft-post
    resource: ../../src/leave-draft-post.ts
    title: src/leave-draft-post.ts, the drafts it can leave, the comment and the post
  - id: leave-draft-pull
    resource: ../../src/leave-draft-pull.ts
    title: src/leave-draft-pull.ts, the pull request, the sign-off comment and the login
  - id: options-leave-draft
    resource: ../../src/options/leave-draft.ts
    title: src/options/leave-draft.ts, the command's flags and usage
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-18T10:06:42Z" }
verified: { by: "human:jjloneman", at: "2026-12-18T21:22:06Z" }
---

# How okf leave-draft leaves drafts from a terminal

A pull request's drafts could be left as drafts only with a `/okf leave-draft` comment typed on GitHub (see [How a record is left as a draft from GitHub](leave-draft.md)), while `okf verify` signs them off from a terminal. Someone working in a terminal switched to the browser, or posted the comment with `gh` by hand. [#510] asked for a command that posts it.

## Decision

As of 2026-12-18, from `src/cli/leave-draft.ts`[^cli-leave-draft], `src/options/leave-draft.ts`[^options-leave-draft], `src/leave-draft-pull.ts`[^leave-draft-pull], `src/leave-draft-post.ts`[^leave-draft-post] and `src/gh.ts`[^gh]:

- **`okf leave-draft` posts the `/okf leave-draft` comment as the person**, and `okf-sign-off.yml` answers it exactly as it answers one typed on GitHub: the same signer check, the same lines, the same `⏳ OKF drafts` status. The command leaves nothing itself.
- **Every GitHub call goes through the `gh` CLI**, signed in as the person, so the comment is theirs and okf-tools never holds their token[^gh].
  - `gh` runs with its prompts and colors off and `GH_FORCE_TTY` and `CLICOLOR_FORCE` unset, either of which would color its JSON in a pipe, with no limit on its output, since one sign-off comment alone can be 65,536 characters.
  - A missing `gh` gets its own line with where to install it; any other failure passes on `gh`'s own message, such as not being signed in, or a remote that isn't on GitHub.
  - **Rejected:** `gh auth token` with okf-tools' own REST client, `src/github-client.ts`, which would put the person's token in okf's process and need its own pull request lookup, which `gh` already does by the branch.
- **It finds the pull request, then names its host, owner and repo in every later call**[^leave-draft-pull]:
  - `--pr <number>` names it, as a number only, so nothing passed through reaches another repo or reads as a flag;
  - otherwise the current branch's one open pull request, from `gh pr list --head`; none, several, or a `HEAD` on no branch is refused, naming `--pr`;
  - a pull request found from the branch must have the local `HEAD` as its head, since the sign-off comment lists the drafts as of the head;
  - a closed or merged one is refused, and so is one from a fork, which a comment's run refuses;
  - the host, owner and repo come from the URL `gh pr view` gives, so a second remote, `GH_REPO` or a second signed-in host can't answer one of the later calls.
- **It reads who `gh` posts as first, and prints it**, refusing a bot's login, such as a `GITHUB_TOKEN` in the environment would give, whose comment no run would trust.
- **The drafts come from the sign-off comment as posted**: the newest comment a workflow's token made that ends in its marker, as the CI run finds it, refused when missing, as of an older head, or from an older OKF check[^leave-draft-pull].
  - Each draft is one it can leave, one already left at its current text, or one `okf.drafts: block` blocks; a line for a record verified before whose cited file changed is skipped, since a comment's run leaves only drafts[^leave-draft-post].
  - A count of drafts the comment had no room to list is named, with "verify them in a terminal", since no comment can leave them.
  - This list is advisory: the run checks each line again against the comment's whole edit history, and decides.
  - **Rejected:** reading the edit history here too, through `gh api graphql`, which would copy the run's trust check for a list the run checks anyway.
- **Without `--yes`, it asks in a terminal**[^cli-leave-draft]:
  - the drafts it can leave are offered; one already left, or blocked, is shown but can't be picked;
  - then it asks to confirm posting, naming the login;
  - it posts the paths picked, never `all`, so a draft a later push adds isn't left by a choice made before it;
  - with nothing to offer, it says so and exits `2`, as `okf verify --yes` does with nothing to verify, pointing at `--yes all` when every draft is already left.
- **`--yes` takes `all` or paths under `okf verify`'s rules**[^options-leave-draft]: `all` or paths need `--yes`, `--yes` needs one of them, `all` with paths is a usage error, and with no terminal and no `--yes` it says prompts need one.
  - `all`, in any case, posts `/okf leave-draft all`, or, when the comment lists no draft that can be left, says so and exits `2`, as the prompts do; a path names a draft by its path from the repo root, as the sign-off comment lists it, and one the comment doesn't list as a draft, or lists as blocked, is refused before anything is posted.
  - A draft already left may be named, or covered by `all`, since asking again posts the status again, which is how a status post that failed is retried.
  - `--dry-run`, with `--yes`, makes every read and check, the head's second read included, prints the comment, and posts nothing.
  - **Rejected:** taking `all` or paths without `--yes`, which would make leaving easier for an agent than verifying, though it clears the same required check.
- **The comment is the command alone on its first line, each path set as code**, so a path holding `@` or `#` notifies or links no one[^leave-draft-post].
  - It's read back with `readCommentCommand`, the run's own reader, before posting, and refused when it wouldn't name the same records, such as a path holding a comma; such a draft is left with `all`, or on GitHub.
  - A comment longer than GitHub takes is refused, saying to name fewer or pass `all`; it never splits into several comments, since the workflow keeps only one waiting run per person and pull request, so a middle comment's run would be cancelled.
  - It writes no "why" lines: one can be added on GitHub after.
- **It reads the pull request's head again just before posting**, and stops when it moved while the person chose, so it never posts on a list they didn't read.
- **It posts with `gh api --method POST`, reading the new comment's URL**, and prints it, then says the run answers it when the call sets `commands: true`, and `⏳ OKF drafts` updates once that run finishes. It never waits for the run.
  - A failed post says the comment may have landed anyway, to look at the pull request before running it again; it never retries.
  - **Rejected:** `gh pr comment --body-file -`, which resolves the repo and host again for itself, while `gh api` posts to the ones the reads used, and answers with the comment as JSON, whose URL is read with `--jq`.
  - **Rejected:** checking for `commands: true` in the checkout, since a comment's run uses the default branch's copy of the caller, which a checkout may not have.
- **An agent runs `okf leave-draft --yes` only when the person asks it to leave drafts**, naming the records they chose, and passes `all` only when they asked for every draft, as `okf guide` says: it clears a required check, so it's their call as much as a sign-off is. Without `--yes` it's for the person.
  - The agent block and the skills are left as they are, since they point at `okf guide` for each command's rule.
- **`src/cli.ts` ends its dispatch with verify's branch behind `satisfies "verify"`**, so a command with no branch of its own fails to typecheck rather than verifying, which `okf leave-draft --yes <path>` would otherwise do.
- **[#510]'s probe on a real pull request** was left to the owner: the run that built this posts no `/okf` comment, so it was checked with `--dry-run` and a stubbed `gh` only.

## Links

- [#510] — the issue, which asked for the command and settled `gh`, the prompts and `--yes` under `okf verify`'s rules.
- [#303] — the `/okf leave-draft` comment this posts (see [How a record is left as a draft from GitHub](leave-draft.md)).

[^cli-leave-draft]: `src/cli/leave-draft.ts`, the command's runner and prompts.

[^gh]: `src/gh.ts`, which runs `gh`.

[^leave-draft-post]: `src/leave-draft-post.ts`, the drafts it can leave, the comment and the post.

[^leave-draft-pull]: `src/leave-draft-pull.ts`, the pull request, the sign-off comment and the login.

[^options-leave-draft]: `src/options/leave-draft.ts`, the command's flags and usage.

[#303]: https://github.com/jjloneman/okf-tools/issues/303
[#510]: https://github.com/jjloneman/okf-tools/issues/510
