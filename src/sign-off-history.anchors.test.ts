import { describe, expect, test } from "vitest";

import {
  edit,
  history,
  revision,
  TICKED,
  UNTICKED,
} from "#test/comment-history";
import { A_LINE, bodyOf, EARLIER, HEAD, HEAD_LINE } from "#test/sign-off-lines";

import {
  EDITED_COMMENT,
  readAnchorLines,
  readAnchors,
} from "./sign-off-history.ts";
import { formatDraftLine, OLDER_COMMENT } from "./sign-off-lines.ts";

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

  test("dates a renewal's line from when it became one", () => {
    // Given - kb/a.md's draft line, then its renewal line at the same blob
    const renew = formatDraftLine({
      blob: "aaaa",
      commit: EARLIER,
      isRenewal: true,
      path: "kb/a.md",
    });
    const comment = history({
      body: bodyOf([renew, HEAD_LINE]),
      revisions: [
        revision({ at: "2026-12-10T12:00:00Z", lines: [renew, HEAD_LINE] }),
        revision({ at: "2026-12-10T11:00:00Z", lines: [A_LINE, HEAD_LINE] }),
      ],
    });

    // When - reading its lines
    const read = readAnchors(comment);

    // Then - a renewal, shown from the change of kind
    expect(read.isOk && read.value.get("kb/a.md")).toMatchObject({
      isRenewal: true,
      shownAt: "2026-12-10T12:00:00Z",
    });
  });

  test("dates each record from its own run when their runs end apart", () => {
    // Given - three records: one held since 11:00, one whose blob changed
    // at 13:00, and one that came back at 12:00
    const b = formatDraftLine({
      blob: "aaaa",
      commit: EARLIER,
      path: "kb/b.md",
    });
    const earlierB = formatDraftLine({
      blob: "bbbb",
      commit: EARLIER,
      path: "kb/b.md",
    });
    const c = formatDraftLine({
      blob: "aaaa",
      commit: EARLIER,
      path: "kb/c.md",
    });
    const now = [A_LINE, b, c, HEAD_LINE];
    const comment = history({
      body: bodyOf(now),
      revisions: [
        revision({ at: "2026-12-10T13:00:00Z", lines: now }),
        revision({
          at: "2026-12-10T12:00:00Z",
          lines: [A_LINE, earlierB, c, HEAD_LINE],
        }),
        revision({
          at: "2026-12-10T11:00:00Z",
          lines: [A_LINE, earlierB, HEAD_LINE],
        }),
        revision({
          at: "2026-12-10T10:00:00Z",
          lines: [earlierB, c, HEAD_LINE],
        }),
      ],
    });

    // When - reading its lines
    const read = readAnchors(comment);

    // Then - each from its own run, whatever the others' runs hold
    expect(
      read.isOk && [...read.value].map(([path, { shownAt }]) => [path, shownAt])
    ).toStrictEqual([
      ["kb/a.md", "2026-12-10T11:00:00Z"],
      ["kb/b.md", "2026-12-10T13:00:00Z"],
      ["kb/c.md", "2026-12-10T12:00:00Z"],
    ]);
  });

  test("dates a line across a revision the history holds twice", () => {
    // Given - the same revision twice, after the one that first showed it
    const twice = revision({
      at: "2026-12-10T12:00:00Z",
      lines: [A_LINE, HEAD_LINE],
    });
    const comment = history({
      revisions: [
        twice,
        twice,
        revision({ at: "2026-12-10T11:00:00Z", lines: [A_LINE, HEAD_LINE] }),
        revision({ at: "2026-12-10T10:00:00Z", lines: [HEAD_LINE] }),
      ],
    });

    // When - reading its lines
    const read = readAnchors(comment);

    // Then - shown from the oldest of the run
    expect(read.isOk && read.value.get("kb/a.md")?.shownAt).toBe(
      "2026-12-10T11:00:00Z"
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

  test("dates a left line across a move of its commit", () => {
    // Given - left at 11:00, then moved to the head when a cited file changed
    const before = formatDraftLine({
      blob: "aaaa",
      commit: HEAD,
      left: { commentId: 9, login: "ann" },
      path: "kb/a.md",
    });
    const comment = history({
      body: bodyOf([LEFT_LINE, HEAD_LINE]),
      revisions: [
        revision({ at: "2026-12-10T12:00:00Z", lines: [LEFT_LINE, HEAD_LINE] }),
        revision({ at: "2026-12-10T11:00:00Z", lines: [before, HEAD_LINE] }),
      ],
    });

    // When - reading its lines
    const read = readAnchorLines(comment);

    // Then - left from 11:00, shown from the move
    expect(read.isOk && read.value.anchors.get("kb/a.md")).toMatchObject({
      leftAt: "2026-12-10T11:00:00Z",
      shownAt: "2026-12-10T12:00:00Z",
    });
  });

  test("dates a left line apart from another record's in the same history", () => {
    // Given - kb/a.md shown at 10:00 and left at 12:00, beside kb/b.md,
    // shown from 11:00
    const other = formatDraftLine({
      blob: "bbbb",
      commit: EARLIER,
      path: "kb/b.md",
    });
    const comment = history({
      body: bodyOf([LEFT_LINE, other, HEAD_LINE]),
      revisions: [
        revision({
          at: "2026-12-10T12:00:00Z",
          lines: [LEFT_LINE, other, HEAD_LINE],
        }),
        revision({
          at: "2026-12-10T11:00:00Z",
          lines: [A_LINE, other, HEAD_LINE],
        }),
        revision({ at: "2026-12-10T10:00:00Z", lines: [A_LINE, HEAD_LINE] }),
      ],
    });

    // When - reading its lines
    const read = readAnchorLines(comment);

    // Then - each time from its own run of the same revisions
    expect(
      read.isOk &&
        [...read.value.anchors.values()].map(({ leftAt, path, shownAt }) => ({
          leftAt,
          path,
          shownAt,
        }))
    ).toStrictEqual([
      {
        leftAt: "2026-12-10T12:00:00Z",
        path: "kb/a.md",
        shownAt: "2026-12-10T10:00:00Z",
      },
      {
        leftAt: undefined,
        path: "kb/b.md",
        shownAt: "2026-12-10T11:00:00Z",
      },
    ]);
  });

  test("refuses a comment someone else edited", () => {
    // When/Then - why
    expect(readAnchorLines(history({ author: "ann" }))).toStrictEqual({
      isOk: false,
      reason: EDITED_COMMENT,
    });
  });
});
