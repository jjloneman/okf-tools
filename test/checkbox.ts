import { formatCheckboxLine } from "../src/sign-off-checkbox.ts";
import {
  type CommentLine,
  type FakeAnswer,
  HISTORY,
  historyAnswer,
  PULL_COMMENTS,
  pullCommentsAnswer,
  SHOWN_AT,
  signOffBody,
} from "./sign-off.ts";

/** The sign-off comment's REST ID in the fake conversation. */
export const SIGN_OFF_COMMENT_ID = 11;

/** When the fake signer ticked the checkbox. */
export const TICKED_AT = "2026-11-30T12:00:00Z";

/** The sign-off comment's text with the checkbox, ticked or not. */
export function checkboxBody(params: {
  /** Whether the checkbox is ticked. @example true */
  isTicked: boolean;

  /** Its records' lines. @example `[{ blob: "aaaa", path: "kb/a.md" }]` */
  lines: readonly CommentLine[];
}): string {
  const { isTicked, lines } = params;
  const heading = "## 📝 Draft records\n\n";

  return signOffBody(lines).replace(
    heading,
    `${heading}${formatCheckboxLine(isTicked)}\n\n`
  );
}

/**
 * An `issue_comment` event for an edit of the sign-off comment on pull
 * request 5, its checkbox ticked, by `jj` at `TICKED_AT`, over the given
 * fields.
 */
export function checkboxEvent(
  params: {
    /** The comment's text now. @example `checkboxBody({ … })` */
    body?: string;

    /** Top-level fields over the event's. @example `{ issue: {} }` */
    overrides?: Record<string, unknown>;
  } = {}
): unknown {
  const { body = checkboxBody({ isTicked: true, lines: [] }), overrides = {} } =
    params;

  return {
    action: "edited",
    comment: {
      body,
      id: SIGN_OFF_COMMENT_ID,
      updated_at: TICKED_AT,
      user: { id: 41_898_282, login: "github-actions[bot]", type: "Bot" },
    },
    issue: { number: 5, pull_request: { url: "https://pulls/5" } },
    repository: { default_branch: "main" },
    sender: { id: 42, login: "jj", type: "User" },
    ...overrides,
  };
}

/**
 * The routes of a sign-off comment the bot posted at `SHOWN_AT` with its
 * checkbox unticked, then someone edited at a time, `jj`'s tick at
 * `TICKED_AT` unless given.
 */
export function tickedRoutes(params: {
  /** The text the edit left, ticked unless given. @example "…" */
  edited?: string;

  /** When they made it. @example "2026-11-30T12:00:00Z" */
  editedAt?: string;

  /** Who made the edit. @example "ann" */
  editor?: string;

  /** Its records' lines. @example `[{ blob: "aaaa", path: "kb/a.md" }]` */
  lines: readonly CommentLine[];

  /** The text the bot posted, unticked unless given. @example "…" */
  posted?: string;
}): Record<string, FakeAnswer> {
  const { editedAt = TICKED_AT, editor = "jj", lines } = params;
  const {
    edited = checkboxBody({ isTicked: true, lines }),
    posted = checkboxBody({ isTicked: false, lines }),
  } = params;

  return {
    [HISTORY]: historyAnswer({
      body: edited,
      revisions: [
        { diff: edited, editedAt, editor: { login: editor } },
        {
          diff: posted,
          editedAt: SHOWN_AT,
          editor: { login: "github-actions" },
        },
      ],
    }),
    [PULL_COMMENTS]: pullCommentsAnswer(edited),
  };
}
