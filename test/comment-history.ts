import type {
  CommentHistory,
  CommentRevision,
} from "../src/sign-off-history.ts";

import { A_LINE, bodyOf, checkboxBodyOf, HEAD_LINE } from "./sign-off-lines.ts";

/** The comment's text with the checkbox ticked. */
export const TICKED: string = checkboxBodyOf({
  isTicked: true,
  lines: [A_LINE, HEAD_LINE],
});

/** The comment's text with the checkbox unticked. */
export const UNTICKED: string = checkboxBodyOf({
  isTicked: false,
  lines: [A_LINE, HEAD_LINE],
});

/** A revision of the given text, by the bot unless given. */
export function edit(params: {
  /** When it was made. @example "2026-12-10T11:00:00Z" */
  at: string;

  /** Its text. @example "## 📝 Draft records…" */
  body: string;

  /** Who made it. @example "ann" */
  editor?: string;
}): CommentRevision {
  const { at, body, editor = "github-actions" } = params;

  return { body, editedAt: at, editor };
}

/** A comment's history, by the bot and never edited unless given. */
export function history(params: Partial<CommentHistory>): CommentHistory {
  return {
    author: "github-actions",
    body: bodyOf([A_LINE, HEAD_LINE]),
    createdAt: "2026-12-10T10:00:00Z",
    revisions: [],
    ...params,
  };
}

/** A revision by the bot at a time, holding the given lines. */
export function revision(params: {
  /** When it was made. @example "2026-12-10T11:00:00Z" */
  at: string;

  /** Who made it. @example "ann" */
  editor?: string;

  /** Its lines. @example [A_LINE, HEAD_LINE] */
  lines: readonly string[];
}): CommentRevision {
  const { at, editor = "github-actions", lines } = params;

  return { body: bodyOf(lines), editedAt: at, editor };
}
