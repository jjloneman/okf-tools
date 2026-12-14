import {
  type CommandFlags,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf review-comments` run was given. */
export type ReviewCommentsOptions = {
  /** The file `okf check --review-file` wrote. @example "drafts.json" */
  draftsFile: string;

  /**
   * Whether the sign-off comment offers the checkbox that verifies every
   * draft marked "not verified", from `--sign-off-checkbox`.
   *
   * @example true
   */
  hasCheckbox: boolean;
};

/**
 * How to call `okf review-comments`, printed for `--help` and after a usage
 * error.
 */
export const REVIEW_COMMENTS_USAGE = `usage: okf review-comments [--sign-off-checkbox] <file>

Keeps one comment on the pull request's conversation that lists the
drafts in <file>, which okf check --review-file wrote, and says how to
verify them.

- It's posted once a draft the pull request changes is reported, then
  edited in place, and kept once every record is settled.

- Its heading counts the drafts to verify, and each row says why a
  draft isn't verified: new in the pull request, edited and never
  verified, or changed since someone verified it, with why folded
  under its row.

- It reads okf.signers from the default branch's package.json. When it
  names anyone, the comment gives /okf verify and /okf leave-draft to
  post; otherwise it says to run okf verify in a terminal.

- It posts the 📝 OKF drafts commit status on the head:
  - failure while a draft waits to be verified or left with
    /okf leave-draft;
  - success once none does;
  - error when it couldn't read the pull request;
  - nothing when a newer push replaced the one checked, whose own run
    posts it.

- With --sign-off-checkbox, the comment also offers a checkbox that
  verifies every draft marked "not verified" when a signer checks it,
  which okf-sign-off.yml's checkbox answers.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_EVENT_PATH.

- The token needs contents: read to read okf.signers, pull-requests:
  write for the comment, and statuses: write for the 📝 OKF drafts status.

It exits 1 when <file> can't be read or isn't a list of findings, or
GitHub refuses the 📝 OKF drafts status, and 0 otherwise.

options:
  --sign-off-checkbox offer the checkbox that verifies every draft
                      marked "not verified"
  --help, -h          print this help`;

/** `okf review-comments`' flags, which `readCommandLine` reads. */
const REVIEW_COMMENTS_FLAGS = {
  help: { short: "h", type: "boolean" },
  "sign-off-checkbox": { type: "boolean" },
} as const satisfies CommandFlags;

/**
 * Read `okf review-comments`' command line into the drafts file it lists,
 * or say why it can't run.
 */
export function parseReviewCommentsArgs(
  args: readonly string[]
): ParsedArgs<ReviewCommentsOptions> {
  const read = readCommandLine({ args, flags: REVIEW_COMMENTS_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const [draftsFile] = positionals;

  return draftsFile === undefined || positionals.length > 1
    ? {
        kind: "invalid",
        message: "Name one file, as okf check --review-file wrote.",
      }
    : {
        kind: "options",
        options: {
          draftsFile,
          hasCheckbox: values["sign-off-checkbox"] === true,
        },
      };
}
