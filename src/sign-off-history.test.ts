import { describe, expect, test } from "vitest";

import {
  A_LINE,
  bodyOf,
  checkboxBodyOf,
  EARLIER,
  HEAD,
  HEAD_LINE,
} from "#test/sign-off-lines";

import {
  type CommentHistory,
  type CommentRevision,
  EDITED_COMMENT,
  findTick,
  findTrustedBody,
  isTrustedHistory,
  readAnchorLines,
  readAnchors,
} from "./sign-off-history.ts";
import { formatDraftLine, OLDER_COMMENT } from "./sign-off-lines.ts";

/** The comment's text with the checkbox unticked. */
const UNTICKED = checkboxBodyOf({
  isTicked: false,
  lines: [A_LINE, HEAD_LINE],
});

/** The comment's text with the checkbox ticked. */
const TICKED = checkboxBodyOf({ isTicked: true, lines: [A_LINE, HEAD_LINE] });

/** A revision of the given text, by the bot unless given. */
function edit(params: {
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
function history(params: Partial<CommentHistory>): CommentHistory {
  return {
    author: "github-actions",
    body: bodyOf([A_LINE, HEAD_LINE]),
    createdAt: "2026-12-10T10:00:00Z",
    revisions: [],
    ...params,
  };
}

/** A revision by the bot at a time, holding the given lines. */
function revision(params: {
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

describe("findTrustedBody", () => {
  test.each([
    {
      description: "the text now, for a trusted comment",
      expected: bodyOf([A_LINE, HEAD_LINE]),
      params: {},
    },
    {
      description: "the bot's newest text before someone else's edit",
      expected: bodyOf([A_LINE, HEAD_LINE]),
      params: {
        body: bodyOf([HEAD_LINE]),
        revisions: [
          revision({ at: "2026-12-10T13:00:00Z", lines: [HEAD_LINE] }),
          revision({ at: "2026-12-10T12:00:00Z", editor: "ann", lines: [] }),
          revision({ at: "2026-12-10T11:00:00Z", lines: [A_LINE, HEAD_LINE] }),
          revision({ at: "2026-12-10T10:00:00Z", lines: [HEAD_LINE] }),
        ],
      },
    },
    {
      description: "the bot's text past one whose text was deleted",
      expected: bodyOf([A_LINE, HEAD_LINE]),
      params: {
        revisions: [
          revision({ at: "2026-12-10T12:00:00Z", editor: "ann", lines: [] }),
          revision({ at: "2026-12-10T11:00:00Z", lines: [A_LINE, HEAD_LINE] }),
          {
            body: undefined,
            editedAt: "2026-12-10T10:00:00Z",
            editor: "github-actions",
          },
        ],
      },
    },
    {
      description: "nothing, when every text the bot wrote was deleted",
      expected: undefined,
      params: {
        revisions: [
          revision({ at: "2026-12-10T12:00:00Z", editor: "ann", lines: [] }),
          {
            body: undefined,
            editedAt: "2026-12-10T10:00:00Z",
            editor: "github-actions",
          },
        ],
      },
    },
    {
      description: "nothing, for a comment someone else posted",
      expected: undefined,
      params: { author: "ann" },
    },
    {
      description: "the bot's newest text past a tick, before someone's edit",
      expected: TICKED.replace("aaaa", "bbbb"),
      params: {
        body: "Ann's list",
        revisions: [
          edit({
            at: "2026-12-10T13:00:00Z",
            body: "Ann's list",
            editor: "ann",
          }),
          edit({
            at: "2026-12-10T12:00:00Z",
            body: TICKED.replace("aaaa", "bbbb"),
          }),
          edit({ at: "2026-12-10T11:00:00Z", body: TICKED, editor: "ann" }),
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      },
    },
  ])("finds $description", ({ expected, params }) => {
    // When/Then - the text
    expect(findTrustedBody(history(params))).toBe(expected);
  });
});

describe("isTrustedHistory", () => {
  test.each([
    { description: "never edited", isTrusted: true, params: {} },
    {
      description: "edited only by the bot",
      isTrusted: true,
      params: {
        revisions: [
          revision({ at: "2026-12-10T11:00:00Z", lines: [A_LINE, HEAD_LINE] }),
        ],
      },
    },
    {
      description: "posted by someone else",
      isTrusted: false,
      params: { author: "ann" },
    },
    {
      description: "posted by a deleted account",
      isTrusted: false,
      params: { author: undefined },
    },
    {
      description: "edited by someone else, then by the bot",
      isTrusted: false,
      params: {
        revisions: [
          revision({ at: "2026-12-10T12:00:00Z", lines: [A_LINE, HEAD_LINE] }),
          revision({
            at: "2026-12-10T11:00:00Z",
            editor: "ann",
            lines: [A_LINE, HEAD_LINE],
          }),
        ],
      },
    },
    {
      description: "with a revision whose text GitHub didn't send",
      isTrusted: false,
      params: {
        revisions: [
          {
            body: undefined,
            editedAt: "2026-12-10T11:00:00Z",
            editor: "github-actions",
          },
        ],
      },
    },
    {
      description: "ticked by someone else, then edited by the bot",
      isTrusted: true,
      params: {
        body: TICKED.replace("aaaa", "bbbb"),
        revisions: [
          edit({
            at: "2026-12-10T12:00:00Z",
            body: TICKED.replace("aaaa", "bbbb"),
          }),
          edit({ at: "2026-12-10T11:00:00Z", body: TICKED, editor: "ann" }),
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      },
    },
    {
      description: "ticked, then unticked, by someone else",
      isTrusted: true,
      params: {
        body: UNTICKED,
        revisions: [
          edit({ at: "2026-12-10T12:00:00Z", body: UNTICKED, editor: "bo" }),
          edit({ at: "2026-12-10T11:00:00Z", body: TICKED, editor: "ann" }),
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      },
    },
    {
      description: "saved unchanged by someone else",
      isTrusted: true,
      params: {
        body: UNTICKED,
        revisions: [
          edit({ at: "2026-12-10T11:00:00Z", body: UNTICKED, editor: "ann" }),
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      },
    },
    {
      description: "ticked with another change by someone else",
      isTrusted: false,
      params: {
        body: TICKED.replace("aaaa", "bbbb"),
        revisions: [
          edit({
            at: "2026-12-10T11:00:00Z",
            body: TICKED.replace("aaaa", "bbbb"),
            editor: "ann",
          }),
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      },
    },
    {
      description: "ticked by someone else after a revision GitHub didn't send",
      isTrusted: false,
      params: {
        body: TICKED,
        revisions: [
          edit({ at: "2026-12-10T11:00:00Z", body: TICKED, editor: "ann" }),
          {
            body: undefined,
            editedAt: "2026-12-10T10:00:00Z",
            editor: "github-actions",
          },
        ],
      },
    },
    {
      description: "whose newest revision isn't its text now",
      isTrusted: false,
      params: {
        revisions: [
          revision({ at: "2026-12-10T11:00:00Z", lines: [HEAD_LINE] }),
        ],
      },
    },
  ])(
    "says whether a comment $description is trusted",
    ({ isTrusted, params }) => {
      // When/Then - the verdict
      expect(isTrustedHistory(history(params))).toBe(isTrusted);
    }
  );
});

describe("findTick", () => {
  /** A history ticked by ann at 11:00, posted at 10:00. */
  const TICKED_HISTORY = history({
    body: TICKED,
    revisions: [
      edit({ at: "2026-12-10T11:00:00Z", body: TICKED, editor: "ann" }),
      edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
    ],
  });

  test("finds the sender's tick at the time the event names", () => {
    // When - ann's tick, the login in another case
    const at = findTick({
      comment: TICKED_HISTORY,
      editedAt: "2026-12-10T11:00:00.000Z",
      login: "Ann",
    });

    // Then - its time, from the history
    expect(at).toBe("2026-12-10T11:00:00Z");
  });

  test.each([
    {
      comment: TICKED_HISTORY,
      description: "someone else's tick",
      editedAt: "2026-12-10T11:00:00Z",
      login: "bo",
    },
    {
      comment: TICKED_HISTORY,
      description: "a tick at another time",
      editedAt: "2026-12-10T11:00:01Z",
      login: "ann",
    },
    {
      comment: history({
        body: UNTICKED,
        revisions: [
          edit({ at: "2026-12-10T11:00:00Z", body: UNTICKED, editor: "ann" }),
          edit({ at: "2026-12-10T10:00:00Z", body: TICKED }),
        ],
      }),
      description: "an untick",
      editedAt: "2026-12-10T11:00:00Z",
      login: "ann",
    },
    {
      comment: history({
        author: "ann",
        body: TICKED,
        revisions: [
          edit({ at: "2026-12-10T11:00:00Z", body: TICKED, editor: "ann" }),
        ],
      }),
      description: "a first revision, with none before it",
      editedAt: "2026-12-10T11:00:00Z",
      login: "ann",
    },
    {
      comment: history({
        body: TICKED,
        revisions: [
          { body: undefined, editedAt: "2026-12-10T11:00:00Z", editor: "ann" },
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      }),
      description: "a revision whose text GitHub didn't send",
      editedAt: "2026-12-10T11:00:00Z",
      login: "ann",
    },
    {
      comment: history({
        body: TICKED,
        revisions: [
          { body: TICKED, editedAt: undefined, editor: undefined },
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      }),
      description: "a revision with no editor or time",
      editedAt: "2026-12-10T11:00:00Z",
      login: "ann",
    },
    {
      comment: history({
        body: TICKED,
        revisions: [
          { body: TICKED, editedAt: undefined, editor: "ann" },
          edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
        ],
      }),
      description: "the sender's revision with no time",
      editedAt: "2026-12-10T11:00:00Z",
      login: "ann",
    },
  ])("finds no tick in $description", ({ comment, editedAt, login }) => {
    // When/Then - nothing
    expect(findTick({ comment, editedAt, login })).toBeUndefined();
  });
});

describe("readAnchors", () => {
  test("dates a line from the comment's post when it was never edited", () => {
    // When/Then - the line, shown when the comment was posted
    expect(readAnchors(history({}))).toStrictEqual({
      isOk: true,
      value: new Map([
        [
          "kb/a.md",
          {
            blob: "aaaa",
            commit: EARLIER,
            leftAt: undefined,
            path: "kb/a.md",
            shownAt: "2026-12-10T10:00:00Z",
          },
        ],
      ]),
    });
  });

  test("dates a line from the start of the newest run of revisions that hold it", () => {
    // Given - a line shown, taken out, then shown again twice
    const comment = history({
      revisions: [
        revision({ at: "2026-12-10T13:00:00Z", lines: [A_LINE, HEAD_LINE] }),
        revision({ at: "2026-12-10T12:00:00Z", lines: [A_LINE, HEAD_LINE] }),
        revision({ at: "2026-12-10T11:00:00Z", lines: [HEAD_LINE] }),
        revision({ at: "2026-12-10T10:00:00Z", lines: [A_LINE, HEAD_LINE] }),
      ],
    });

    // When - reading its lines
    const read = readAnchors(comment);

    // Then - shown from its return
    expect(read.isOk && read.value.get("kb/a.md")?.shownAt).toBe(
      "2026-12-10T12:00:00Z"
    );
  });

  test("dates a line across someone's tick from when the bot showed it", () => {
    // Given - a line the bot showed at 10:00, ticked at 11:00
    const comment = history({
      body: TICKED,
      revisions: [
        edit({ at: "2026-12-10T11:00:00Z", body: TICKED, editor: "ann" }),
        edit({ at: "2026-12-10T10:00:00Z", body: UNTICKED }),
      ],
    });

    // When - reading its lines
    const read = readAnchors(comment);

    // Then - shown at 10:00, the tick no break in it
    expect(read.isOk && read.value.get("kb/a.md")?.shownAt).toBe(
      "2026-12-10T10:00:00Z"
    );
  });

  test("refuses a comment someone else edited", () => {
    // When/Then - why
    expect(readAnchors(history({ author: "ann" }))).toStrictEqual({
      isOk: false,
      reason: EDITED_COMMENT,
    });
  });

  test("refuses a trusted comment it can't read", () => {
    // When/Then - why
    expect(readAnchors(history({ body: bodyOf([A_LINE]) }))).toStrictEqual({
      isOk: false,
      reason: OLDER_COMMENT,
    });
  });
});

describe("readAnchorLines", () => {
  /** kb/a.md's line once ann left it. */
  const LEFT_LINE = formatDraftLine({
    blob: "aaaa",
    commit: EARLIER,
    left: { commentId: 9, login: "ann" },
    path: "kb/a.md",
  });

  test("dates when a line was left from the revisions that hold it", () => {
    // Given - the line shown, then left
    const comment = history({
      body: bodyOf([LEFT_LINE, HEAD_LINE]),
      revisions: [
        revision({ at: "2026-12-10T12:00:00Z", lines: [LEFT_LINE, HEAD_LINE] }),
        revision({ at: "2026-12-10T11:00:00Z", lines: [A_LINE, HEAD_LINE] }),
      ],
    });

    // When - reading its lines
    const read = readAnchorLines(comment);

    // Then - shown from the first revision, left from the second
    expect(read).toStrictEqual({
      isOk: true,
      value: {
        anchors: new Map([
          [
            "kb/a.md",
            {
              blob: "aaaa",
              commit: EARLIER,
              left: { commentId: 9, login: "ann" },
              leftAt: "2026-12-10T12:00:00Z",
              path: "kb/a.md",
              shownAt: "2026-12-10T11:00:00Z",
            },
          ],
        ]),
        lines: {
          head: HEAD,
          lines: new Map([
            [
              "kb/a.md",
              {
                blob: "aaaa",
                commit: EARLIER,
                left: { commentId: 9, login: "ann" },
                path: "kb/a.md",
              },
            ],
          ]),
          unreachable: undefined,
        },
      },
    });
  });

  test("dates a left line from a revision left by the same comment only", () => {
    // Given - left by another comment, then by comment 9
    const other = formatDraftLine({
      blob: "aaaa",
      commit: EARLIER,
      left: { commentId: 8, login: "ann" },
      path: "kb/a.md",
    });
    const comment = history({
      body: bodyOf([LEFT_LINE, HEAD_LINE]),
      revisions: [
        revision({ at: "2026-12-10T12:00:00Z", lines: [LEFT_LINE, HEAD_LINE] }),
        revision({ at: "2026-12-10T11:00:00Z", lines: [other, HEAD_LINE] }),
      ],
    });

    // When - reading its lines
    const read = readAnchorLines(comment);

    // Then - left when comment 9's line first showed
    expect(read.isOk && read.value.anchors.get("kb/a.md")?.leftAt).toBe(
      "2026-12-10T12:00:00Z"
    );
  });

  test("refuses a comment someone else edited", () => {
    // When/Then - why
    expect(readAnchorLines(history({ author: "ann" }))).toStrictEqual({
      isOk: false,
      reason: EDITED_COMMENT,
    });
  });
});
