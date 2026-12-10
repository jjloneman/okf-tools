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

- It signs a record only when:
  - the person has write access, and okf.signers on the default
    branch maps their login, whatever its case, to the actor they
    sign as;
  - the run started from the default branch, and is a first attempt,
    not a re-run, and a comment's sender is its author;
  - the pull request is open, and its branch is in this repo;
  - the record has an open draft review comment from okf-check.yml,
    on the file its marker names and edited by no one but the bot,
    whose marker names the record's text at the head, posted or last
    edited before the second the run started, or the command's comment
    was posted.

- It refuses every other record, and says why on the pull request,
  as it does when there's no open draft review comment for all;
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
  - a record is left when each open draft review comment on it passes
    the checks above, and isn't one okf.drafts: block gave;
  - it replies in each with a note naming the person, then resolves it;
  - a record whose review comment is already resolved at its text at
    the head counts as left, and nothing is committed.

- A comment's run reacts to it once the signer is checked: thumbs up
  when every record asked for was done, thumbs down otherwise.

- Any other event, or a comment that isn't a new command on a pull
  request, does nothing.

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
