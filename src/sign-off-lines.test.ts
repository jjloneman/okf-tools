import fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  type CommentHistory,
  type CommentRevision,
  EDITED_COMMENT,
  findTrustedBody,
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
  isTrustedHistory,
  OLDER_COMMENT,
  readAnchors,
  readDraftLines,
  readListedLines,
} from "./sign-off-lines.ts";

/** A fabricated head commit. */
const HEAD = "e8da3644c0b1e8da3644c0b1e8da3644c0b1e8da";

/** A fabricated earlier commit. */
const EARLIER = "0123456789abcdef0123456789abcdef01234567";

/** The head line for `HEAD`. */
const HEAD_LINE = formatHeadLine(HEAD);

/** The line for `kb/a.md`, written for `EARLIER`. */
const A_LINE = formatDraftLine({
  blob: "aaaa",
  commit: EARLIER,
  path: "kb/a.md",
});

/** The listed line for `kb/b.md`, written for `HEAD`. */
const LISTED_LINE = formatListedLine({
  blob: "bbbb",
  commit: HEAD,
  path: "kb/b.md",
});

/** The fixed seed and run count of the round-trip property. */
const RUN_OPTIONS = { numRuns: 300, seed: 7 };

/** A comment's text of the given lines, after a heading. */
function bodyOf(lines: readonly string[]): string {
  return ["## 📝 Draft records", "", ...lines].join("\n");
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

describe("readDraftLines", () => {
  test("reads each line and the head, whatever the line breaks", () => {
    // Given - lines split by CRLF, a lone CR and LF, and one for a path with a space
    const spaced = formatDraftLine({
      blob: "bbbb",
      commit: HEAD,
      path: "kb/my b.md",
    });
    const body = `Intro.\r\n${A_LINE}\r${spaced}\n${HEAD_LINE}`;

    // When/Then - both lines, and the head
    expect(readDraftLines(body)).toStrictEqual({
      isOk: true,
      value: {
        head: HEAD,
        lines: new Map([
          ["kb/a.md", { blob: "aaaa", commit: EARLIER, path: "kb/a.md" }],
          ["kb/my b.md", { blob: "bbbb", commit: HEAD, path: "kb/my b.md" }],
        ]),
      },
    });
  });

  test.each([
    { description: "inside a row", text: `- see ${A_LINE}` },
    {
      description: "with a short commit",
      text: "<!-- okf-draft: kb%2Fa.md aaaa e8da364 -->",
    },
    {
      description: "whose path isn't valid percent-encoding",
      text: `<!-- okf-draft: kb%E0%A4%A.md aaaa ${HEAD} -->`,
    },
    { description: "that's only listed", text: LISTED_LINE },
  ])("skips a line $description", ({ text }) => {
    // When - reading it beside the head line
    const read = readDraftLines(bodyOf([text, HEAD_LINE]));

    // Then - no line
    expect(read).toStrictEqual({
      isOk: true,
      value: { head: HEAD, lines: new Map() },
    });
  });

  test("refuses a comment with no head line, as an older check's", () => {
    // When/Then - why
    expect(readDraftLines(bodyOf([A_LINE]))).toStrictEqual({
      isOk: false,
      reason: OLDER_COMMENT,
    });
  });

  test("refuses a comment that lists a record twice", () => {
    // Given - two lines for kb/a.md
    const again = formatDraftLine({
      blob: "ffff",
      commit: HEAD,
      path: "kb/a.md",
    });

    // When/Then - why
    expect(readDraftLines(bodyOf([A_LINE, again, HEAD_LINE]))).toStrictEqual({
      isOk: false,
      reason:
        "The sign-off comment lists kb/a.md twice, so it can't say which line counts; re-run the OKF check, then ask again.",
    });
  });

  test("reads back every line it writes", () => {
    // Given - any set of records, with any paths, blobs and commits
    const commit = fc.stringMatching(/^[0-9a-f]{40}$/u);
    const line = fc
      .record({
        blob: fc.stringMatching(/^[0-9a-f]{1,64}$/u),
        commit,
        path: fc.string({ minLength: 1, unit: "grapheme" }),
      })
      .map((each) => ({ ...each }));

    fc.assert(
      fc.property(
        fc.uniqueArray(line, { selector: ({ path }) => path }),
        commit,
        (lines, head) => {
          // When - writing them and reading them back
          const read = readDraftLines(
            bodyOf([...lines.map(formatDraftLine), formatHeadLine(head)])
          );

          // Then - the same lines and head
          expect(read).toStrictEqual({
            isOk: true,
            value: {
              head,
              lines: new Map(lines.map((each) => [each.path, each])),
            },
          });
        }
      ),
      RUN_OPTIONS
    );
  });
});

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
  ])("finds $description", ({ expected, params }) => {
    // When/Then - the text
    expect(findTrustedBody(history(params))).toBe(expected);
  });
});

describe("readListedLines", () => {
  test("reads lines of both kinds", () => {
    // When/Then - both, by path
    expect(
      readListedLines(bodyOf([A_LINE, LISTED_LINE, HEAD_LINE]))
    ).toStrictEqual(
      new Map([
        ["kb/a.md", { blob: "aaaa", commit: EARLIER, path: "kb/a.md" }],
        ["kb/b.md", { blob: "bbbb", commit: HEAD, path: "kb/b.md" }],
      ])
    );
  });

  test.each([
    { body: undefined, description: "no text" },
    { body: bodyOf([A_LINE]), description: "an older check's text" },
  ])("reads nothing from $description", ({ body }) => {
    // When/Then - nothing
    expect(readListedLines(body)).toStrictEqual(new Map());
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
