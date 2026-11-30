import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";

import { describeError } from "../output.ts";
import { isHelpAsked } from "./shared.ts";

/** What an `okf sign-off` run was given: nothing, since its event says all. */
export type SignOffOptions = Record<string, never>;

/**
 * How to call `okf sign-off`, printed for `--help` and after a usage error.
 */
export const SIGN_OFF_USAGE = `usage: okf sign-off

Signs a pull request's draft records off on behalf of the person who
asked, from a manual run of the reusable okf-sign-off.yml workflow, and
leaves the commit for the workflow to push.

- It signs a record only when:
  - the person has write access, and okf.signers on the default
    branch maps their login, whatever its case, to the actor they
    sign as;
  - the run started from the default branch, and is a first attempt,
    not a re-run;
  - the pull request is open, its branch is in this repo, and the
    checkout is its head;
  - the record has an open draft review comment from okf-check.yml,
    on the file its marker names and edited by no one but the bot,
    whose marker names the record's text at the head, posted or last
    edited before the second the run started.

- It refuses every other record, and says why on the pull request,
  as it does when there's no open draft review comment for all;
  before the signer is checked, it only prints why, so no one else
  can make it comment.

- It signs each record with its own okf verify, so one it can't sign
  doesn't stop the rest; one okf verify skips, as already signed off,
  is listed as refused.

- With OKF_APP_SLUG set, it commits as that app's bot user.

- Any event but workflow_dispatch does nothing.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REF,
  GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID,
  GITHUB_RUN_ATTEMPT, GITHUB_OUTPUT and OKF_APP_SLUG.

- The token needs contents: read, pull-requests: write to comment,
  and actions: read to see when the run started.

- The run's inputs are pull-request, its number, and paths, the
  records from the repo root split by commas, or all in any case.

- It writes the outputs branch, head, the commit it checked, and
  signed, the count it signed.

It exits 0 when it signs any record, or the event asks for none, and 1
otherwise.

options:
  --help, -h  print this help`;

/** Read `okf sign-off`'s command line, which takes no arguments. */
export function parseSignOffArgs(
  args: readonly string[]
): ParsedArgs<SignOffOptions> {
  let parsed: ReturnType<typeof parseSignOffLine>;

  try {
    parsed = parseSignOffLine(args);
  } catch (error) {
    return isHelpAsked(args)
      ? { kind: "help" }
      : { kind: "invalid", message: describeError(error) };
  }

  return parsed.values.help === true
    ? { kind: "help" }
    : { kind: "options", options: {} };
}

/**
 * Run `parseArgs` over `okf sign-off`'s flags.
 *
 * - It throws on an unknown flag or any argument, which the caller turns
 *   into a usage error.
 */
function parseSignOffLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: false,
    args: [...args],
    options: { help: { short: "h", type: "boolean" } },
    strict: true,
  });
}
