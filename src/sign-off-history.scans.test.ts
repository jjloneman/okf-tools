/*
 * How often `readAnchorLines` scans a revision's text: once, however many
 * records it lists, not once for each record, which took about ten times as
 * long on a dashboard of 100 boxes checked one by one (#545).
 *
 * - `sign-off-lines.ts` is spied on, not replaced, so each scan still runs
 *   for real and only the calls are counted.
 */

import { beforeEach, describe, expect, test, vi } from "vitest";

import { history, revision } from "#test/comment-history";
import { bodyOf, EARLIER, HEAD_LINE } from "#test/sign-off-lines";

import { readAnchorLines } from "./sign-off-history.ts";
import { formatDraftLine, scanLines } from "./sign-off-lines.ts";

vi.mock(import("./sign-off-lines.ts"), { spy: true });

/** The records the comment lists, each left by `ann`, so dated twice. */
const PATHS = ["kb/a.md", "kb/b.md", "kb/c.md"];

/** Each record's line, at the same blob throughout. */
const LINES = PATHS.map((path) =>
  formatDraftLine({
    blob: "aaaa",
    commit: EARLIER,
    left: { commentId: 9, login: "ann" },
    path,
  })
);

/** The comment's text at every revision. */
const BODY = bodyOf([...LINES, HEAD_LINE]);

/** The revisions' times, newest first. */
const TIMES = [
  "2026-12-10T13:00:00Z",
  "2026-12-10T12:00:00Z",
  "2026-12-10T11:00:00Z",
  "2026-12-10T10:00:00Z",
];

describe("readAnchorLines's scans", () => {
  beforeEach(() => {
    vi.mocked(scanLines).mockClear();
  });

  test("scans each revision once, for all the records and both their times", () => {
    // Given - three left records, held through four revisions
    const comment = history({
      body: BODY,
      revisions: TIMES.map((at) =>
        revision({ at, lines: [...LINES, HEAD_LINE] })
      ),
    });

    // When - reading its lines
    const read = readAnchorLines(comment);

    // Then - every line dated from the oldest, by one scan a revision
    expect(
      read.isOk &&
        [...read.value.anchors.values()].map(({ leftAt, shownAt }) => [
          leftAt,
          shownAt,
        ])
    ).toStrictEqual(PATHS.map(() => [TIMES.at(-1), TIMES.at(-1)]));

    expect(vi.mocked(scanLines)).toHaveBeenCalledTimes(TIMES.length);
  });

  test("scans no revision older than the one every record's run ends at", () => {
    // Given - four revisions, the second newest listing no record
    const comment = history({
      body: BODY,
      revisions: TIMES.map((at, index) =>
        revision({
          at,
          lines: index === 1 ? [HEAD_LINE] : [...LINES, HEAD_LINE],
        })
      ),
    });

    // When - reading its lines
    const read = readAnchorLines(comment);

    // Then - dated from the newest, and the two oldest never scanned
    expect(read.isOk && read.value.anchors.get("kb/a.md")?.shownAt).toBe(
      TIMES[0]
    );

    expect(vi.mocked(scanLines)).toHaveBeenCalledTimes(2);
  });

  test("scans again for the next read, keeping nothing between them", () => {
    // Given - a comment read once
    const comment = history({
      body: BODY,
      revisions: TIMES.map((at) =>
        revision({ at, lines: [...LINES, HEAD_LINE] })
      ),
    });

    readAnchorLines(comment);
    vi.mocked(scanLines).mockClear();

    // When - reading it again
    readAnchorLines(comment);

    // Then - each revision is scanned afresh
    expect(vi.mocked(scanLines)).toHaveBeenCalledTimes(TIMES.length);
  });
});
