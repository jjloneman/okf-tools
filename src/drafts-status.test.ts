import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import { COMMENT_CASE_ARB, wordCase } from "#test/sign-off-text";

import {
  countLinesWaiting,
  countStatesWaiting,
  planDraftsStatus,
} from "./drafts-status.ts";
import { planLineLeave } from "./leave-draft-lines.ts";
import { type DraftLine, readDraftLines } from "./sign-off-lines.ts";

/** The fixed seed and run count of the properties. */
const RUN_OPTIONS = { numRuns: 300, seed: 11 };

/** The summary's waiting count. */
const SUMMARY_WAITING = new RegExp(
  String.raw`^\*\*[0-9]+ draft records?\*\*, (?<count>[0-9]+) waiting`,
  "mu"
);

/** A ready line for a record. */
function line(params: {
  /** Whether its repo blocks drafts. @example true */
  isBlocked?: boolean;

  /** Whether someone left it. @example true */
  isLeft?: boolean;

  /** The record. @example "kb/a.md" */
  path: string;
}): [string, DraftLine] {
  const { isBlocked, isLeft = false, path } = params;

  return [
    path,
    {
      blob: "aaaa",
      commit: HEAD_COMMIT,
      ...(isBlocked === undefined ? {} : { isBlocked }),
      ...(isLeft ? { left: { commentId: 9, login: "ann" } } : {}),
      path,
    },
  ];
}

/** Generated comments in a repo that doesn't block drafts. */
const UNBLOCKED_ARB = COMMENT_CASE_ARB.map((comment) => ({
  ...comment,
  isBlocked: false,
}));

describe("countLinesWaiting", () => {
  test("counts each line not left, a blocked one even if left, and the unreachable", () => {
    // Given - a ready line, a left one, a blocked left one, and two with no line
    const entries = [
      line({ path: "kb/a.md" }),
      line({ isLeft: true, path: "kb/b.md" }),
      line({ isBlocked: true, isLeft: true, path: "kb/c.md" }),
    ];
    const lines = new Map(entries);

    // When/Then - four wait
    expect(
      countLinesWaiting({ head: HEAD_COMMIT, lines, unreachable: 2 })
    ).toBe(4);
  });

  test("gives no count for a comment that doesn't say how many have no line", () => {
    // When/Then - unknown
    expect(
      countLinesWaiting({
        head: HEAD_COMMIT,
        lines: new Map(),
        unreachable: undefined,
      })
    ).toBeUndefined();
  });
});

describe("countStatesWaiting", () => {
  test("counts each record that needs a sign-off, and each other in the diff", () => {
    // Given - one of each state, all but one in the diff
    const files = new Map([
      ["kb/a.md", "aaaa"],
      ["kb/b.md", "bbbb"],
      ["kb/c.md", "cccc"],
      ["kb/d.md", "dddd"],
    ]);

    // When - counting
    const waiting = countStatesWaiting({
      files,
      isBlocked: false,
      states: [
        { blob: "aaaa", isChanged: false, path: "kb/a.md", state: "sign-off" },
        { isChanged: false, path: "kb/b.md", state: "elsewhere" },
        { isChanged: false, path: "kb/out.md", state: "elsewhere" },
        {
          isChanged: false,
          left: { commentId: 9, login: "ann" },
          path: "kb/c.md",
          state: "draft",
        },
        { isChanged: false, path: "kb/d.md", state: "settled" },
      ],
    });

    // Then - the sign-off and the one elsewhere in the diff
    expect(waiting).toBe(2);
  });

  test("agrees with the comment's summary and its lines, whatever the records", () => {
    fc.assert(
      fc.property(COMMENT_CASE_ARB, (comment) => {
        // When - counting from the states, and from the comment they write
        const body = wordCase(comment);
        const lines = readDraftLines(body);
        const summary = SUMMARY_WAITING.exec(body)?.groups?.count;
        const waiting = countStatesWaiting(comment);

        // Then - the same count each way, none with no summary of drafts
        expect(lines.isOk && countLinesWaiting(lines.value)).toBe(waiting);
        expect(Number(summary ?? 0)).toBe(waiting);
      }),
      RUN_OPTIONS
    );
  });
});

describe("planDraftsStatus", () => {
  test.each([
    {
      description: "none waiting",
      expected: {
        description: "No draft waits for a sign-off.",
        state: "success",
      },
      isBlocked: false,
      waiting: 0,
    },
    {
      description: "one waiting",
      expected: {
        description: "1 draft waits for a sign-off or /okf leave-draft.",
        state: "failure",
      },
      isBlocked: false,
      waiting: 1,
    },
    {
      description: "several waiting in a repo that blocks drafts",
      expected: {
        description: "3 drafts wait for a sign-off; this repo blocks drafts.",
        state: "failure",
      },
      isBlocked: true,
      waiting: 3,
    },
    {
      description: "an unknown count",
      expected: {
        description: "Drafts wait for a sign-off or /okf leave-draft.",
        state: "failure",
      },
      isBlocked: false,
      waiting: undefined,
    },
  ])("plans $description", ({ expected, isBlocked, waiting }) => {
    // When/Then - the status
    expect(planDraftsStatus({ isBlocked, waiting })).toStrictEqual(expected);
  });
});

describe("a comment's round trip to /okf leave-draft", () => {
  test("refuses every ready line where the repo blocks drafts", () => {
    fc.assert(
      fc.property(
        COMMENT_CASE_ARB.map((comment) => ({ ...comment, isBlocked: true })),
        (comment) => {
          // Given - the comment the states write, its lines shown before the ask
          const read = readDraftLines(wordCase(comment));
          const lines = read.isOk ? read.value.lines : new Map();
          const anchors = new Map(
            [...lines].map(([path, each]) => [
              path,
              { ...each, leftAt: undefined, shownAt: "2026-12-09T18:04:00Z" },
            ])
          );

          // When - asked to leave all
          const plan = planLineLeave({
            anchors,
            askedAt: "2026-12-09T19:00:00Z",
            files: comment.files,
            requested: "all",
            retry: "post the command again",
            unread: new Map(),
          });

          // Then - nothing left, every ready line refused
          expect({
            already: plan.already,
            leave: plan.leave,
            refused: plan.refused.map(({ path }) => path),
          }).toStrictEqual({
            already: [],
            leave: [],
            refused: [...lines.keys()],
          });
        }
      ),
      RUN_OPTIONS
    );
  });

  test("leaves each record the comment says needs a sign-off, and counts each left one as left", () => {
    fc.assert(
      fc.property(UNBLOCKED_ARB, (comment) => {
        // Given - the comment the states write, its lines shown before the ask
        const read = readDraftLines(wordCase(comment));
        const lines = read.isOk ? read.value.lines : new Map();
        const anchors = new Map(
          [...lines].map(([path, each]) => [
            path,
            { ...each, leftAt: undefined, shownAt: "2026-12-09T18:04:00Z" },
          ])
        );

        // When - asked to leave all, each record at its blob
        const plan = planLineLeave({
          anchors,
          askedAt: "2026-12-09T19:00:00Z",
          files: comment.files,
          requested: "all",
          retry: "post the command again",
          unread: new Map(),
        });

        // Then - each sign-off left, each left draft in the diff already left
        expect(plan).toStrictEqual({
          already: comment.states
            .filter(
              (record) =>
                record.state === "draft" && comment.files.has(record.path)
            )
            .map(({ path }) => path),
          leave: comment.states
            .filter((record) => record.state === "sign-off")
            .map(({ path }) => path)
            .sort((a, b) => a.localeCompare(b)),
          refused: [],
        });
      }),
      RUN_OPTIONS
    );
  });
});
