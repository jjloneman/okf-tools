import {
  type CommandFlags,
  findNoPathsProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf sign-off` run was given; its event says the rest. */
export type SignOffOptions = {
  /**
   * Whether it verifies what was checked on the dashboard, from
   * `--dashboard`, rather than on a pull request.
   *
   * @example true
   */
  isDashboard: boolean;
};

/**
 * How to call `okf sign-off`, printed for `--help` and after a usage error.
 */
export const SIGN_OFF_USAGE = `usage: okf sign-off [--dashboard]

Verifies a pull request's draft records on behalf of the person who
asked, from a run of the reusable okf-sign-off.yml workflow, in one
commit through GitHub's API, with no checkout.

- A person asks with a manual run, or with a new comment on the pull
  request whose first line is /okf verify all, or /okf verify and
  records from the repo root split by commas.

- Or by checking the sign-off comment's box, which asks for all, as
  the edit's sender:
  - it finds that person's check in the comment's edit history, at the
    time the edit's event names, and refuses when it isn't there yet;
  - an edit that does anything else, or of another comment, does
    nothing, and the run reacts to nothing.

- It verifies a record only when:
  - the person has write access, and \`signers\` in the default
    branch's okf config maps their login, whatever its case, to the actor they
    verify as;
  - the run started from the default branch, and is a first attempt,
    not a re-run, and a comment's sender is its author;
  - the pull request is open, and its branch is in this repo;
  - the sign-off comment from okf-check.yml's review-comments, which
    no one but the bot ever edited, but to check or uncheck its box,
    lists the record on a hidden line naming its text at the head,
    shown unbroken since before the second the run started, or the
    command's comment was posted, or the box was checked;
  - all skips a record /okf leave-draft left, while naming one
    verifies it, unless it was left at or after the second they asked.

- It refuses every other record, and says why on the pull request,
  as it does for all when the sign-off comment
  marks no draft "not verified", or there's no sign-off comment;
  before the signer is checked, it only prints why, so no one else
  can make it comment.

- It reads each record at the pull request's head, and verifies it as
  okf verify --yes would, refusing one okf verify would refuse or skip,
  such as one already verified, so one doesn't stop the rest.

- It commits the rest in one commit on the pull request's branch, only
  while the branch is still at the head it read them at, as the
  token's owner, signed by GitHub.

- A comment whose first line is /okf leave-draft, then all or records,
  leaves records as drafts instead, after the same checks:
  - the sign-off comment must list the drafts as of the pull request's
    head, and a record is left when its line passes the checks above
    and isn't one \`drafts: block\` gave;
  - it writes left and the person's login on each record's line in the
    sign-off comment, in one edit with OKF_ACTIONS_TOKEN, then posts the
    ⏳ OKF drafts status: success once nothing is left waiting;
  - a record whose line already says left counts as left, it still
    posts the status, and nothing is committed.

- A comment's run reacts to it once the signer is checked: thumbs up
  when every record asked for was done, thumbs down otherwise.

- Any other event, a comment that isn't a new command on a pull
  request, or an edit that doesn't leave the sign-off comment's
  box checked, does nothing.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REF,
  GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID and
  GITHUB_RUN_ATTEMPT, and OKF_ACTIONS_TOKEN for /okf leave-draft.

- The token needs contents: write to read the records and commit,
  pull-requests: write to comment and react, and actions: read to see
  when a manual run started. A GitHub
  App's token, since a commit made with GITHUB_TOKEN starts no
  workflow.

- OKF_ACTIONS_TOKEN is the job's own GITHUB_TOKEN, with pull-requests:
  write and statuses: write, so the sign-off comment stays
  github-actions[bot]'s alone and the status is GitHub Actions'.

- A manual run's inputs are pull-request, its number, and paths, the
  records from the repo root split by commas, or all in any case.

With --dashboard, it verifies the records signers checked on the issue
okf dashboard --checkbox keeps, on one pull request from the branch
okf-sign-off/dashboard, as okf-dashboard.yml runs it:

- Any run from the default branch does the same: it reads every box
  checked now and every sign-off already waiting, keeps those that pass
  the checks, and rebuilds the branch from the default branch with
  them. With none left, it closes the pull request.

- It verifies a record only when:
  - the issue's edit history shows a person checking its box, in a text
    no one but the bot had written, and not unchecking it since;
  - that person is a signer with write access, as above;
  - the record's text is the one its row named, and the row was there
    before the check;
  - no file the record cites changed since its row was first shown.

- It takes a sign-off back off the pull request when one of those stops
  holding, and comments on the issue, as it does for a check it refuses.

- It reads the issue with OKF_ACTIONS_TOKEN, which needs issues: write,
  and does the rest with GITHUB_TOKEN, a GitHub App's token with
  contents: write and pull-requests: write.

- It writes two job outputs for okf dashboard --checkbox: standing, what
  waits on the pull request, and refused, the records it refused.

- It exits 1 when it can't read or write something, leaving the boxes
  checked for the next run, and 0 otherwise.

Without --dashboard, it exits 0 when it verifies or leaves any record,
posting the ⏳ OKF drafts status after a leave, or the event asks for none,
and 1 otherwise.

options:
  --dashboard  verify what was checked on the dashboard issue
  --help, -h   print this help`;

/** `okf sign-off`'s flags, which `readCommandLine` reads. */
const SIGN_OFF_FLAGS = {
  dashboard: { type: "boolean" },
  help: { short: "h", type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf sign-off`'s command line, which takes no paths. */
export function parseSignOffArgs(
  args: readonly string[]
): ParsedArgs<SignOffOptions> {
  const read = readCommandLine({ args, flags: SIGN_OFF_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const problem = findNoPathsProblem({
    command: "okf sign-off",
    positionals: read.line.positionals,
  });

  return problem === undefined
    ? {
        kind: "options",
        options: { isDashboard: read.line.values.dashboard === true },
      }
    : { kind: "invalid", message: problem };
}
