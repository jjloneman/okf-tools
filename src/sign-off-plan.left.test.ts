import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import { anchor, FILES, LEFT_BY, TIMES } from "#test/sign-off-plan";

import type { ReviewThread } from "./review-plan.ts";

import { isLeftLine, planSignOff } from "./sign-off-plan.ts";

/** A resolved draft thread on a record, as leaving it as a draft leaves it. */
function leftThread(params: {
  /** The blob its marker names. @example "aaaa" */
  blob: string;

  /** The record. @example "kb/a.md" */
  path: string;
}): ReviewThread {
  const { blob, path } = params;

  return {
    blob,
    changedAt: "2026-11-30T10:00:00Z",
    code: "T001",
    commentBody: "",
    commentId: 1,
    commit: HEAD_COMMIT,
    editor: undefined,
    id: `T-${path}`,
    isResolved: true,
    path,
    threadPath: path,
  };
}

describe("planSignOff's left drafts", () => {
  test("skips, for all, a record whose thread at its blob was resolved", () => {
    // Given - two current lines, one record left as a draft, and an old resolved thread on the other
    const anchors = new Map([
      anchor({ blob: "aaaa", path: "kb/a.md" }),
      anchor({ blob: "bbbb", path: "kb/b.md" }),
    ]);
    const threads = [
      leftThread({ blob: "aaaa", path: "kb/a.md" }),
      leftThread({ blob: "old", path: "kb/b.md" }),
    ];

    // When - asked for all
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: "all",
      threads,
      unread: new Map(),
    });

    // Then - only the other signed
    expect(plan).toStrictEqual({
      refused: [],
      sign: [{ commit: HEAD_COMMIT, path: "kb/b.md" }],
    });
  });

  test.each([
    {
      description: "skips a record whose resolved thread someone edited",
      sign: [],
      thread: { editor: "ann" },
    },
    {
      description: "signs a record whose resolved thread isn't a draft's",
      sign: [{ commit: HEAD_COMMIT, path: "kb/a.md" }],
      thread: { code: "T002" },
    },
  ])("$description, for all", ({ sign, thread }) => {
    // Given - a current line, and a resolved thread at its blob
    const anchors = new Map([anchor({ blob: "aaaa", path: "kb/a.md" })]);
    const threads = [
      { ...leftThread({ blob: "aaaa", path: "kb/a.md" }), ...thread },
    ];

    // When - asked for all
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: "all",
      threads,
      unread: new Map(),
    });

    // Then - signed only when no draft thread was resolved
    expect(plan).toStrictEqual({ refused: [], sign });
  });

  test("refuses a named record left as a draft", () => {
    // Given - a current line, on a record left as a draft
    const anchors = new Map([anchor({ blob: "aaaa", path: "kb/a.md" })]);
    const threads = [leftThread({ blob: "aaaa", path: "kb/a.md" })];

    // When - asked for it
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: ["kb/a.md"],
      threads,
      unread: new Map(),
    });

    // Then - refused, saying how to sign it
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/a.md",
          reason:
            "was left as a draft: its review comment is resolved, so unresolve it first to sign it off here",
        },
      ],
      sign: [],
    });
  });
});

describe("planSignOff's lines left with /okf leave-draft", () => {
  test("skips, for all, a record whose line says it was left", () => {
    // Given - two current lines, one left before the run
    const anchors = new Map([
      anchor({
        blob: "aaaa",
        leftAt: "2026-11-30T11:00:00Z",
        path: "kb/a.md",
      }),
      anchor({ blob: "bbbb", path: "kb/b.md" }),
    ]);

    // When - asked for all
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: "all",
      threads: [],
      unread: new Map(),
    });

    // Then - only the other signed
    expect(plan).toStrictEqual({
      refused: [],
      sign: [{ commit: HEAD_COMMIT, path: "kb/b.md" }],
    });
  });

  test("signs, for all, a left line in a repo that blocks drafts", () => {
    // Given - a blocked line that says left
    const anchors = new Map([
      anchor({
        blob: "aaaa",
        isBlocked: true,
        leftAt: "2026-11-30T11:00:00Z",
        path: "kb/a.md",
      }),
    ]);

    // When - asked for all
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: "all",
      threads: [],
      unread: new Map(),
    });

    // Then - signed, since a blocked draft can't be left
    expect(plan.sign).toStrictEqual([{ commit: HEAD_COMMIT, path: "kb/a.md" }]);
  });

  test("signs a named record left before the person asked", () => {
    // Given - a line left an hour before the run
    const anchors = new Map([
      anchor({
        blob: "aaaa",
        leftAt: "2026-11-30T11:00:00Z",
        path: "kb/a.md",
      }),
    ]);

    // When - asked for it by name
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: ["kb/a.md"],
      threads: [],
      unread: new Map(),
    });

    // Then - signed anyway
    expect(plan).toStrictEqual({
      refused: [],
      sign: [{ commit: HEAD_COMMIT, path: "kb/a.md" }],
    });
  });

  test.each([
    { at: "2026-11-30T12:00:01Z", description: "after the person asked" },
    { at: "2026-11-30T12:00:00Z", description: "in the second they asked" },
    { at: "not a time", description: "at a time it can't read" },
  ])("refuses a named record left $description", ({ at }) => {
    // Given - the line's left time
    const anchors = new Map([
      anchor({ blob: "aaaa", leftAt: at, path: "kb/a.md" }),
    ]);

    // When - asked for it by name
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: ["kb/a.md"],
      threads: [],
      unread: new Map(),
    });

    // Then - refused, asking them to read the comment first
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/a.md",
          reason:
            "was left as a draft after you asked, so read the sign-off comment, then start a new run",
        },
      ],
      sign: [],
    });
  });
});

describe("isLeftLine", () => {
  test.each([
    { description: "a line no one left", expected: false, line: {} },
    { description: "a left line", expected: true, line: { left: LEFT_BY } },
    {
      description: "a left line in a repo that blocks drafts",
      expected: false,
      line: { isBlocked: true, left: LEFT_BY },
    },
  ])("says whether $description counts as left", ({ expected, line }) => {
    // When/Then - the verdict
    expect(
      isLeftLine({
        blob: "aaaa",
        commit: HEAD_COMMIT,
        path: "kb/a.md",
        ...line,
      })
    ).toBe(expected);
  });
});
