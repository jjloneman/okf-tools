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
    no one but the bot ever edited, lists the record on a hidden line
    naming its text at the head, shown unbroken since before the second
    the run started, or the command's comment or reply was posted;
  - for a reply, its own thread is also an open draft review comment
    at that text, edited by no one but the bot, posted or last edited
    before the reply;
  - no review thread at that text was resolved to leave it as a draft,
    which all skips.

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
  or a reply of /okf leave-draft alone, leaves records as drafts
  instead, after the same checks:
  - a record is left when each open draft review comment on it passes
    the checks above, and isn't one okf.drafts: block gave;
  - it replies in each with a note naming the person, then resolves it;
  - a record whose review comment is already resolved at its text at
    the head counts as left, and nothing is committed.

- A comment's run reacts to it once the signer is checked: thumbs up
  when every record asked for was done, thumbs down otherwise. A relay
  run reacts to each reply the same way, for its own record.

- Any other event, a comment that isn't a new command on a pull
  request, or a relay run with no new reply that asks, does nothing.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REF,
  GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID and
  GITHUB_RUN_ATTEMPT.

- The token needs contents: write to read the records, commit and
  resolve review comments, pull-requests: write to comment, reply and
  react, and actions: read to see when a manual run started. A GitHub
  App's token, since a commit made with GITHUB_TOKEN starts no
  workflow.

- A manual run's inputs are pull-request, its number, and paths, the
  records from the repo root split by commas, or all in any case.

It exits 0 when it signs or leaves any record, or the event asks for
none, and 1 otherwise.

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
