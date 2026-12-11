import {
  type CommandFlags,
  findNoPathsProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf sign-off` run was given: nothing, since its event says all. */
export type SignOffOptions = Record<string, never>;

/**
 * How to call `okf sign-off`, printed for `--help` and after a usage error.
 */
export const SIGN_OFF_USAGE = `usage: okf sign-off

Signs a pull request's draft records off on behalf of the person who
asked, from a run of the reusable okf-sign-off.yml workflow, in one
commit through GitHub's API, with no checkout.

- A person asks with a manual run, or with a new comment on the pull
  request whose first line is /okf verify all, or /okf verify and
  records from the repo root split by commas.

- Or by ticking the sign-off comment's checkbox in a web browser,
  which asks for all, as the edit's sender:
  - it finds that person's tick in the comment's edit history, at the
    time the edit's event names, and refuses when it isn't there yet;
  - an edit that does anything else, or of another comment, does
    nothing, and the run reacts to nothing.

- Or with a reply in a draft's review thread whose first line is
  /okf verify alone, which a relay workflow's run hands on:
  - it answers each of the person's replies in okf-check.yml's
    threads, unedited, shown in the ten minutes before the relay's run
    was created, that it hasn't reacted to yet;
  - each reply asks for its own thread's record alone, and one that
    names records is refused.

- It signs a record only when:
  - the person has write access, and okf.signers on the default
    branch maps their login, whatever its case, to the actor they
    sign as;
  - the run started from the default branch, and is a first attempt,
    not a re-run, a comment's sender is its author, and a relay run
    is a first attempt that its actor started;
  - the pull request is open, and its branch is in this repo;
  - the sign-off comment from okf-check.yml's sign-off-comment, which
    no one but the bot ever edited, but to tick or untick its checkbox,
    lists the record on a hidden line naming its text at the head,
    shown unbroken since before the second the run started, or the
    command's comment or reply was posted, or the checkbox was ticked;
  - for a reply, its own thread is also an open draft review comment
    at that text, edited by no one but the bot, posted or last edited
    before the reply;
  - no review thread at that text was resolved to leave it as a draft,
    which all skips;
  - all also skips a record /okf leave-draft left, while naming one
    signs it, unless it was left at or after the second they asked.

- It refuses every other record, and says why on the pull request, or
  in a reply's own thread, as it does for all when the sign-off comment
  lists nothing ready, or there's no sign-off comment;
  before the signer is checked, it only prints why, so no one else
  can make it comment.

- It reads each record at the pull request's head, and signs it off as
  okf verify --yes would, refusing one okf verify would refuse or skip,
  such as one already signed off, so one doesn't stop the rest.

- It commits the rest in one commit on the pull request's branch, only
  while the branch is still at the head it read them at, as the
  token's owner, signed by GitHub.

- A comment whose first line is /okf leave-draft, then all or records,
  leaves records as drafts instead, after the same checks:
  - the sign-off comment must list the drafts as of the pull request's
    head, and a record is left when its line passes the checks above
    and isn't one okf.drafts: block gave;
  - it writes left and the person's login on each record's line in the
    sign-off comment, in one edit with OKF_ACTIONS_TOKEN, then posts the
    OKF drafts status: success once nothing is left waiting;
  - a record whose line already says left counts as left, it still
    posts the status, and nothing is committed.

- A reply of /okf leave-draft alone, in a draft's review thread, still
  replies in each open draft review comment on its record with a note
  naming the person, then resolves it, and posts no status.

- A comment's run reacts to it once the signer is checked: thumbs up
  when every record asked for was done, thumbs down otherwise. A relay
  run reacts to each reply the same way, for its own record.

- Any other event, a comment that isn't a new command on a pull
  request, an edit that doesn't leave the sign-off comment's checkbox
  ticked, or a relay run with no new reply that asks, does nothing.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REF,
  GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID and
  GITHUB_RUN_ATTEMPT, and OKF_ACTIONS_TOKEN for /okf leave-draft.

- The token needs contents: write to read the records, commit and
  resolve review comments, pull-requests: write to comment, reply and
  react, and actions: read to see when a manual run started. A GitHub
  App's token, since a commit made with GITHUB_TOKEN starts no
  workflow.

- OKF_ACTIONS_TOKEN is the job's own GITHUB_TOKEN, with pull-requests:
  write and statuses: write, so the sign-off comment stays
  github-actions[bot]'s alone and the status is GitHub Actions'.

- A manual run's inputs are pull-request, its number, and paths, the
  records from the repo root split by commas, or all in any case.

It exits 0 when it signs or leaves any record, posting the OKF drafts
status after a leave, or the event asks for none, and 1 otherwise.

options:
  --help, -h  print this help`;

/** `okf sign-off`'s one flag, which `readCommandLine` reads. */
const SIGN_OFF_FLAGS = {
  help: { short: "h", type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf sign-off`'s command line, which takes no paths or flags. */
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
    ? { kind: "options", options: {} }
    : { kind: "invalid", message: problem };
}
