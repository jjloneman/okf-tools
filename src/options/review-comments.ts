import {
  type CommandFlags,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf review-comments` run was given. */
export type ReviewCommentsOptions = {
  /**
   * Whether each review comment offers a reply with the command too, from
   * `--thread-replies`.
   *
   * @example true
   */
  canReplyInThread: boolean;

  /** The file `okf check --review-file` wrote. @example "drafts.json" */
  draftsFile: string;

  /**
   * Whether the sign-off comment offers the checkbox that signs off every
   * ready record, from `--sign-off-checkbox`.
   *
   * @example true
   */
  hasCheckbox: boolean;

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
export const REVIEW_COMMENTS_USAGE = `usage: okf review-comments [--sign-off-comment [--thread-replies]
                            [--sign-off-checkbox]] <file>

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

- It posts the OKF drafts commit status on the head: failure while a
  draft waits for a sign-off or /okf leave-draft, success once none
  does, and error when it couldn't read the pull request; nothing when
  a newer push replaced the one checked, whose own run posts it.

- With --thread-replies too, each review comment also says to reply
  /okf verify or /okf leave-draft in its thread, which the caller's relay
  workflow and okf-sign-off.yml's thread-replies answer.

- With --sign-off-checkbox too, the comment offers a checkbox that signs
  off every record it lists as ready when a signer ticks it in a web
  browser, which okf-sign-off.yml's checkbox answers.

It runs in GitHub Actions:

- It reads GITHUB_TOKEN, GITHUB_REPOSITORY and GITHUB_EVENT_PATH.

- The token needs pull-requests: write to post, and contents: write to
  resolve and to read okf.signers, and with --sign-off-comment,
  statuses: write for the OKF drafts status.

It exits 1 when <file> can't be read or isn't a list of findings, or
GitHub refuses the OKF drafts status, and 0 otherwise.

options:
  --sign-off-comment  keep the sign-off comment, and give the /okf verify
                      and /okf leave-draft lines in each review comment
  --thread-replies    say to reply with those commands in each review
                      comment too; needs --sign-off-comment
  --sign-off-checkbox offer the checkbox that signs off every ready
                      record; needs --sign-off-comment
  --help, -h          print this help`;

/** `okf review-comments`' flags, which `readCommandLine` reads. */
const REVIEW_COMMENTS_FLAGS = {
  help: { short: "h", type: "boolean" },
  "sign-off-checkbox": { type: "boolean" },
  "sign-off-comment": { type: "boolean" },
  "thread-replies": { type: "boolean" },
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
  const isSignOffComment = values["sign-off-comment"] === true;
  const canReplyInThread = values["thread-replies"] === true;
  const hasCheckbox = values["sign-off-checkbox"] === true;

  if (canReplyInThread && !isSignOffComment) {
    return {
      kind: "invalid",
      message:
        "Pass --thread-replies with --sign-off-comment, whose lines it offers as replies.",
    };
  }

  if (hasCheckbox && !isSignOffComment) {
    return {
      kind: "invalid",
      message:
        "Pass --sign-off-checkbox with --sign-off-comment, the comment that holds the checkbox.",
    };
  }

  return draftsFile === undefined || positionals.length > 1
    ? {
        kind: "invalid",
        message: "Name one file, as okf check --review-file wrote.",
      }
    : {
        kind: "options",
        options: {
          canReplyInThread,
          draftsFile,
          hasCheckbox,
          isSignOffComment,
        },
      };
}
