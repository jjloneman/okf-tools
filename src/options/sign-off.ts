import type { CommandFlags, ParsedArgs } from "./shared.ts";

import { findNoPathsProblem, readCommandLine } from "./shared.ts";

/** What an `okf sign-off` run was given: nothing, since its event says all. */
export type SignOffOptions = Record<string, never>;

/**
 * How to call `okf sign-off`, printed for `--help` and after a usage error.
 */
export const SIGN_OFF_USAGE = `usage: okf sign-off

Signs a pull request's draft records off on behalf of the person who
asked, from a manual run of the reusable okf-sign-off.yml workflow, in
one commit through GitHub's API, with no checkout.

- It signs a record only when:
  - the person has write access, and okf.signers on the default
    branch maps their login, whatever its case, to the actor they
    sign as;
  - the run started from the default branch, and is a first attempt,
    not a re-run;
  - the pull request is open, and its branch is in this repo;
  - the record has an open draft review comment from okf-check.yml,
    on the file its marker names and edited by no one but the bot,
    whose marker names the record's text at the head, posted or last
    edited before the second the run started.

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

- Any event but workflow_dispatch does nothing.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REF,
  GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID and
  GITHUB_RUN_ATTEMPT.

- The token needs contents: write to read the records and commit,
  pull-requests: write to comment, and actions: read to see when the
  run started. A GitHub App's token, since a commit made with
  GITHUB_TOKEN starts no workflow.

- The run's inputs are pull-request, its number, and paths, the
  records from the repo root split by commas, or all in any case.

It exits 0 when it signs any record, or the event asks for none, and 1
otherwise.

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
