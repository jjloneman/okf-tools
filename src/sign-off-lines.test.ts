import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { A_LINE, bodyOf, EARLIER, HEAD, HEAD_LINE } from "#test/sign-off-lines";

import {
  canWriteLeft,
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
  formatUnreachableLine,
  OLDER_COMMENT,
  readDraftLines,
  readListedLines,
} from "./sign-off-lines.ts";

/** The listed line for `kb/b.md`, written for `HEAD`. */
const LISTED_LINE = formatListedLine({
  blob: "bbbb",
  commit: HEAD,
  path: "kb/b.md",
});

/** The fixed seed and run count of the round-trip property. */
const RUN_OPTIONS = { numRuns: 300, seed: 7 };

describe("readDraftLines", () => {
  test("reads each line and the head, whatever the line breaks", () => {
    // Given - lines split by CRLF, a lone CR and LF, and one for a path with a
    // space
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
        unreachable: undefined,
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
      value: { head: HEAD, lines: new Map(), unreachable: undefined },
    });
  });

  test("reads a line's blocked and left tokens, and the unreachable count", () => {
    // Given - a blocked line, a left line and the count
    const blocked = formatDraftLine({
      blob: "aaaa",
      commit: HEAD,
      isBlocked: true,
      path: "kb/a.md",
    });
    const left = formatDraftLine({
      blob: "bbbb",
      commit: HEAD,
      left: { commentId: 42, login: "dependabot[bot]" },
      path: "kb/b.md",
    });

    // When - reading them
    const read = readDraftLines(
      bodyOf([blocked, left, HEAD_LINE, formatUnreachableLine(3)])
    );

    // Then - each token, and the count
    expect(read).toStrictEqual({
      isOk: true,
      value: {
        head: HEAD,
        lines: new Map([
          [
            "kb/a.md",
            { blob: "aaaa", commit: HEAD, isBlocked: true, path: "kb/a.md" },
          ],
          [
            "kb/b.md",
            {
              blob: "bbbb",
              commit: HEAD,
              left: { commentId: 42, login: "dependabot[bot]" },
              path: "kb/b.md",
            },
          ],
        ]),
        unreachable: 3,
      },
    });
  });

  test("keeps the first unreachable count it reads", () => {
    // When - reading two counts
    const read = readDraftLines(
      bodyOf([HEAD_LINE, formatUnreachableLine(0), formatUnreachableLine(2)])
    );

    // Then - the first
    expect(read.isOk && read.value.unreachable).toBe(0);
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
        "The sign-off comment lists `kb/a.md` twice, so it can't say which line counts; re-run the OKF check, then ask again.",
    });
  });

  test("reads back every line it writes", () => {
    // Given - any set of records, with any paths, blobs and commits
    const commit = fc.stringMatching(/^[0-9a-f]{40}$/u);
    const line = fc
      .record(
        {
          blob: fc.stringMatching(/^[0-9a-f]{1,64}$/u),
          commit,
          isBlocked: fc.constant(true),
          isRenewal: fc.constant(true),
          left: fc.record({
            commentId: fc.integer({ max: 2 ** 40, min: 1 }),
            login: fc.stringMatching(
              /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\[bot\])?$/u
            ),
          }),
          path: fc.string({ minLength: 1, unit: "grapheme" }),
        },
        { requiredKeys: ["blob", "commit", "path"] }
      )
      .map(({ left, ...each }) => ({
        ...each,
        ...(left === undefined ? {} : { left: { ...left } }),
      }));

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
              unreachable: undefined,
            },
          });
        }
      ),
      RUN_OPTIONS
    );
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

  test("reads both kinds of renewal line as renewals", () => {
    // Given - kb/a.md's line to verify it again, and kb/b.md's listed one
    const renew = { blob: "aaaa", commit: HEAD, isRenewal: true };
    const lines = [
      formatDraftLine({ ...renew, path: "kb/a.md" }),
      formatListedLine({ ...renew, path: "kb/b.md" }),
      HEAD_LINE,
    ];

    // When/Then - both, marked as renewals
    expect(readListedLines(bodyOf(lines))).toStrictEqual(
      new Map([
        ["kb/a.md", { ...renew, path: "kb/a.md" }],
        ["kb/b.md", { ...renew, path: "kb/b.md" }],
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

describe("canWriteLeft", () => {
  test.each([
    { description: "a login", expected: true, login: "mona-acme" },
    { description: "a bot's login", expected: true, login: "renovate[bot]" },
    { description: "a login with a space", expected: false, login: "a b" },
    { description: "a login that ends a line", expected: false, login: "a-->" },
  ])("reads $description as writable: $expected", ({ expected, login }) => {
    // When/Then - only a login that fits the token
    expect(canWriteLeft(login)).toBe(expected);
  });
});
