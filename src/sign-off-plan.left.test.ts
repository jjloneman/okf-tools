import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import { anchor, FILES, LEFT_BY, TIMES } from "#test/sign-off-plan";

import { isLeftLine, planSignOff } from "./sign-off-plan.ts";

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
