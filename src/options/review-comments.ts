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
   * Whether to keep the sign-off comment on the conversation, and give
   * each review comment the `/okf verify` and `/okf leave-draft` lines,
   * from `--sign-off-comment`.
   *
   * @example true
   */
  isSignOffComment: boolean;
};

/**
 * How to call `okf review-comments`, printed for `--help` and after a usage
 * error.
 */
export const REVIEW_COMMENTS_USAGE = `usage: okf review-comments [--sign-off-comment] <file>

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

With --sign-off-comment:

- It reads okf.signers from the default branch's package.json.

- When it names anyone, each review comment gives the /okf verify line
  that signs its record off, and the /okf leave-draft line that leaves it
  a draft, to post on the conversation.

- It keeps one comment on the conversation listing the drafts and how to
  sign them off, posted once a draft is reported, then edited in place,
  and kept once every record is settled.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_EVENT_PATH.

- The token needs pull-requests: write to post, and contents: write to
  resolve and to read okf.signers.

It exits 1 when <file> can't be read or isn't a list of findings, and 0
otherwise.

options:
  --sign-off-comment  keep the sign-off comment, and give the /okf verify
                      and /okf leave-draft lines in each review comment
  --help, -h          print this help`;

/** `okf review-comments`' flags, which `readCommandLine` reads. */
const REVIEW_COMMENTS_FLAGS = {
  help: { short: "h", type: "boolean" },
  "sign-off-comment": { type: "boolean" },
} as const satisfies CommandFlags;

/**
 * Read `okf review-comments`' command line into the drafts file it posts,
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
          isSignOffComment: values["sign-off-comment"] === true,
        },
      };
}
