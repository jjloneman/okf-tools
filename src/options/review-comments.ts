import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";

import { describeError } from "../output.ts";
import { isHelpAsked } from "./shared.ts";

/** What an `okf review-comments` run was given. */
export type ReviewCommentsOptions = {
  /** The file `okf check --review-file` wrote. @example "drafts.json" */
  draftsFile: string;
};

/**
 * How to call `okf review-comments`, printed for `--help` and after a usage
 * error.
 */
export const REVIEW_COMMENTS_USAGE = `usage: okf review-comments <file>

Posts each draft in <file>, which okf check --review-file wrote, as a
review comment on the pull request, so the owner can resolve it to
acknowledge that the record merges as a draft.

- A later run finds its own comment by a hidden marker, and edits it
  rather than posting again.

- A resolved thread stays resolved until the record changes again.

- An open thread whose draft is gone is resolved.

- These print as annotations instead:
  - a draft outside the pull request's diff;
  - a comment GitHub refuses;
  - every draft, when the pull request can't be read, or a newer push
    has replaced the one checked.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_EVENT_PATH.

- The token needs pull-requests: write to post, and contents: write to
  resolve.

It exits 1 when <file> can't be read or isn't a list of findings, and 0
otherwise.

options:
  --help, -h  print this help`;

/**
 * Read `okf review-comments`' command line into the drafts file it posts,
 * or say why it can't run.
 */
export function parseReviewCommentsArgs(
  args: readonly string[]
): ParsedArgs<ReviewCommentsOptions> {
  let parsed: ReturnType<typeof parseReviewCommentsLine>;

  try {
    parsed = parseReviewCommentsLine(args);
  } catch (error) {
    return isHelpAsked(args)
      ? { kind: "help" }
      : { kind: "invalid", message: describeError(error) };
  }

  const { positionals, values } = parsed;

  if (values.help === true) {
    return { kind: "help" };
  }

  const [draftsFile] = positionals;

  return draftsFile === undefined || positionals.length > 1
    ? {
        kind: "invalid",
        message: "Name one file, as okf check --review-file wrote.",
      }
    : { kind: "options", options: { draftsFile } };
}

/**
 * Run `parseArgs` over `okf review-comments`' flags.
 *
 * - It throws on an unknown flag, which the caller turns into a usage error.
 */
function parseReviewCommentsLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: { help: { short: "h", type: "boolean" } },
    strict: true,
  });
}
