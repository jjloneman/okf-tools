import fc from "fast-check";
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import { COMMENT_CASE_ARB, wordCase } from "#test/sign-off-text";

import {
  countLinesWaiting,
  countStatesWaiting,
  DRAFTS_CONTEXT,
  planDraftsStatus,
} from "./drafts-status.ts";
import { planLineLeave } from "./leave-draft-lines.ts";
import { type DraftLine, readDraftLines } from "./sign-off-lines.ts";

/** The fixed seed and run count of the properties. */
const RUN_OPTIONS = { numRuns: 300, seed: 11 };

/** The part of a ruleset file that names its required checks. */
type Ruleset = {
  /** Its rules. @example `[{ type: "required_status_checks", … }]` */
  rules: {
    /** The rule's settings. @example `{ required_status_checks: […] }` */
    parameters?: {
      /** Each required check. @example `[{ context: "🔷 Typecheck", … }]` */
      required_status_checks?: {
        /** The check's name. @example "⏳ OKF drafts" */
        context: string;

        /** The app that must post it. @example 15368 */
        integration_id: number;
      }[];
    };
  }[];
};

/**
 * A character past U+FFFF, 4 bytes in UTF-8, which GitHub refuses in a
 * status's name: it answered 422 "Context doesn't accept 4-byte Unicode" to
 * one in a probe on 2026-12-14.
 */
const FOUR_BYTE_CHARACTER = /[\u{10000}-\u{10FFFF}]/u;

/** GitHub Actions' app ID, which a ruleset requires the status from. */
const GITHUB_ACTIONS_ID = 15_368;

/** This repo's ruleset for `main`, which requires the status. */
const RULESET_PATH = new URL("../.github/rulesets/main.json", import.meta.url);

/** The heading's waiting count. */
const HEADING_WAITING = /^## 📝 (?<count>[0-9]+) drafts? to verify$/mu;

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

describe("DRAFTS_CONTEXT", () => {
  test("holds no character GitHub refuses in a status's name", () => {
    // Given - the name every run posts
    const context = DRAFTS_CONTEXT;

    // When - it's searched for a character past U+FFFF
    const isRefused = FOUR_BYTE_CHARACTER.test(context);

    // Then - it has none, which GitHub would answer with a 422
    expect(isRefused).toBe(false);
  });

  test("names the status with its emoji, as callers' rulesets require it", () => {
    // Given - the name every run posts

    // When - it's read
    const context = DRAFTS_CONTEXT;

    // Then - it's the name a caller's ruleset must list
    expect(context).toBe("⏳ OKF drafts");
  });

  test("is the name this repo's ruleset requires from GitHub Actions", async () => {
    // Given - this repo's ruleset, as `gh api` reapplies it
    const text = await readFile(RULESET_PATH, { encoding: "utf8" });

    // When - its required checks are read
    const { rules } = JSON.parse(text) as Ruleset;
    const checks = rules.flatMap(
      (rule) => rule.parameters?.required_status_checks ?? []
    );

    // Then - one is the status, from GitHub Actions
    expect(checks).toContainEqual({
      context: DRAFTS_CONTEXT,
      integration_id: GITHUB_ACTIONS_ID,
    });

    expect(checks.map((check) => check.context)).not.toContain("OKF drafts");
  });
});

describe("countLinesWaiting", () => {
  test("counts each line not left, a blocked one even if left, and the unreachable", () => {
    /*
     * Given - a ready line, a left one, a blocked left one, a renewal's, and
     * two with no line
     */
    const entries = [
      line({ path: "kb/a.md" }),
      line({ isLeft: true, path: "kb/b.md" }),
      line({ isBlocked: true, isLeft: true, path: "kb/c.md" }),
    ];
    const lines = new Map([
      ...entries,
      [
        "kb/d.md",
        { blob: "dddd", commit: HEAD_COMMIT, isRenewal: true, path: "kb/d.md" },
      ],
    ]);

    // When/Then - four wait, the renewal not among them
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
  test("counts only each record that needs a sign-off", () => {
    // When - counting one of each state
    const waiting = countStatesWaiting({
      isBlocked: false,
      states: [
        {
          blob: "aaaa",
          isNew: false,
          path: "kb/a.md",
          state: "sign-off",
        },
        { path: "kb/out.md", state: "elsewhere" },
        {
          left: { commentId: 9, login: "ann" },
          path: "kb/c.md",
          state: "draft",
        },
        { path: "kb/d.md", state: "settled" },
      ],
    });

    // Then - the sign-off alone
    expect(waiting).toBe(1);
  });

  test("agrees with the comment's heading and its lines, whatever the records", () => {
    fc.assert(
      fc.property(COMMENT_CASE_ARB, (comment) => {
        // When - counting from the states, and from the comment they write
        const body = wordCase(comment);
        const lines = readDraftLines(body);
        const heading = HEADING_WAITING.exec(body)?.groups?.count;
        const waiting = countStatesWaiting(comment);

        // Then - the same count each way, none with no count in the heading
        expect(lines.isOk && countLinesWaiting(lines.value)).toBe(waiting);
        expect(Number(heading ?? 0)).toBe(waiting);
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
        description: "No draft is waiting to be verified.",
        state: "success",
      },
      isBlocked: false,
      waiting: 0,
    },
    {
      description: "one waiting",
      expected: {
        description: "1 draft to verify or leave with /okf leave-draft.",
        state: "failure",
      },
      isBlocked: false,
      waiting: 1,
    },
    {
      description: "several waiting in a repo that blocks drafts",
      expected: {
        description: "3 drafts to verify; this repo blocks drafts.",
        state: "failure",
      },
      isBlocked: true,
      waiting: 3,
    },
    {
      description: "an unknown count",
      expected: {
        description: "Drafts to verify or leave with /okf leave-draft.",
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
          // Given - the comment the states write, its lines shown before the
          // ask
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
