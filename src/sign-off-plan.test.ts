import { describe, expect, test } from "vitest";

import type { ReviewThread } from "./review-plan.ts";

import {
  planSignOff,
  readRequestedPaths,
  wordSignOffComment,
} from "./sign-off-plan.ts";

/** Each changed file's blob at the head. */
const FILES: ReadonlyMap<string, string> = new Map([
  ["kb/a.md", "aaaa"],
  ["kb/b.md", "bbbb"],
  ["kb/c.md", "cccc"],
  ["kb/d.md", "dddd"],
]);

/** When the run started: after every thread's comment by default. */
const TIMES = { askedAt: "2026-11-30T12:00:00Z" };

/** A draft's open review thread on a record, at the given blob. */
function thread(params: {
  /** The blob its marker names. @example "aaaa" */
  blob: string;

  /** When its comment last changed. @example "2026-11-30T10:00:00Z" */
  changedAt?: string | undefined;

  /** The finding's code. @example "T001" */
  code?: string;

  /** Whether it's resolved. @example true */
  isResolved?: boolean;

  /** The record. @example "kb/a.md" */
  path: string;
}): ReviewThread {
  const {
    blob,
    changedAt = "2026-11-30T10:00:00Z",
    code = "T001",
    isResolved = false,
    path,
  } = params;

  return {
    blob,
    changedAt,
    code,
    commentBody: "",
    commentId: 1,
    editor: undefined,
    id: `T-${path}`,
    isResolved,
    path,
    threadPath: path,
  };
}

describe("planSignOff", () => {
  test("signs every record whose open draft thread is current, for all", () => {
    // Given - one current thread, one outdated, one resolved, one on another code, and one resolved by a run
    const threads = [
      thread({ blob: "aaaa", path: "kb/a.md" }),
      thread({ blob: "old", path: "kb/b.md" }),
      thread({ blob: "cccc", isResolved: true, path: "kb/c.md" }),
      thread({ blob: "dddd", code: "T007", path: "kb/d.md" }),
      thread({ blob: "0", path: "kb/e.md" }),
    ];

    // When - asked for all
    const plan = planSignOff({
      ...TIMES,
      files: FILES,
      requested: "all",
      threads,
    });

    // Then - the current one signed, the outdated one refused, the rest not asked for
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/b.md",
          reason:
            "changed after its review comment was posted; try again once the OKF check on the latest commit has run",
        },
      ],
      sign: ["kb/a.md"],
    });
  });

  test("signs the named records it can, sorted, and refuses one with no open thread", () => {
    // Given - two current threads
    const threads = [
      thread({ blob: "bbbb", path: "kb/b.md" }),
      thread({ blob: "aaaa", path: "kb/a.md" }),
    ];

    // When - asked for both, out of order, and one with no thread
    const plan = planSignOff({
      ...TIMES,
      files: FILES,
      requested: ["kb/b.md", "kb/c.md", "kb/a.md"],
      threads,
    });

    // Then - both signed, sorted, and the third refused
    expect(plan).toStrictEqual({
      refused: [
        { path: "kb/c.md", reason: "has no open draft review comment" },
      ],
      sign: ["kb/a.md", "kb/b.md"],
    });
  });
});

describe("planSignOff's thread choice and times", () => {
  test("prefers the open thread that names the record's blob", () => {
    // Given - a current thread, then an outdated one, on the same record
    const threads = [
      thread({ blob: "aaaa", path: "kb/a.md" }),
      { ...thread({ blob: "old", path: "kb/a.md" }), id: "T-old" },
    ];

    // When - asked for it
    const plan = planSignOff({
      ...TIMES,
      files: FILES,
      requested: ["kb/a.md"],
      threads,
    });

    // Then - signed by the current thread
    expect(plan).toStrictEqual({ refused: [], sign: ["kb/a.md"] });
  });

  test.each([
    { at: "2026-11-30T12:00:01Z", description: "after the run started" },
    {
      at: "2026-11-30T12:00:00Z",
      description: "in the second the run started",
    },
    { at: undefined, description: "at a time it doesn't know" },
  ])("refuses a record whose comment changed $description", ({ at }) => {
    // Given - the thread's time
    const threads = [
      { ...thread({ blob: "aaaa", path: "kb/a.md" }), changedAt: at },
    ];

    // When - asked for it
    const plan = planSignOff({
      ...TIMES,
      files: FILES,
      requested: ["kb/a.md"],
      threads,
    });

    // Then - refused, asking for a new run
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/a.md",
          reason:
            "has a review comment posted or edited after this run was started, so read it, then start a new run",
        },
      ],
      sign: [],
    });
  });
});

describe("readRequestedPaths", () => {
  test.each([
    { description: "all", expected: "all", text: " all " },
    {
      description: "All, as a phone may type it",
      expected: "all",
      text: "All",
    },
    {
      description: "paths split at commas and line breaks, deduplicated",
      expected: ["kb/a.md", "kb/my b.md"],
      text: "./kb/a.md, kb/my b.md\nkb/a.md",
    },
  ])("reads $description", ({ expected, text }) => {
    // When/Then - the records asked for
    expect(readRequestedPaths(text)).toStrictEqual({
      isOk: true,
      value: expected,
    });
  });

  test.each([
    {
      description: "nothing",
      reason: "Name the records to sign off, or all.",
      text: " , ",
    },
    {
      description: "all beside a path",
      reason: "Name records, or all, not both.",
      text: "all, kb/a.md",
    },
  ])("refuses $description", ({ reason, text }) => {
    // When/Then - why
    expect(readRequestedPaths(text)).toStrictEqual({ isOk: false, reason });
  });
});

describe("wordSignOffComment", () => {
  test("words a refusal with a reason", () => {
    // When/Then - one line
    expect(wordSignOffComment({ login: "jj", outcome: "No signers." })).toBe(
      "**OKF sign-off for `jj`**: refused. No signers."
    );
  });

  test("lists what it signed, then what it refused, each path as code", () => {
    // Given - a plan with both, one path holding a backtick
    const plan = {
      refused: [
        { path: "kb/`b`.md", reason: "has no open draft review comment" },
      ],
      sign: ["kb/a.md"],
    };

    // When/Then - both lists
    expect(wordSignOffComment({ login: "jj", outcome: plan })).toBe(
      [
        "**OKF sign-off for `jj`**",
        "",
        "Signed off in this run's commit, which reaches the branch only if the run's push succeeds:",
        "",
        "- `kb/a.md`",
        "",
        "Refused:",
        "",
        "- ``kb/`b`.md`` has no open draft review comment.",
      ].join("\n")
    );
  });

  test("lists only what it refused when it signed nothing", () => {
    // Given - a plan that signs nothing
    const plan = {
      refused: [
        { path: "kb/a.md", reason: "has no open draft review comment" },
      ],
      sign: [],
    };

    // When/Then - the refusals alone
    expect(wordSignOffComment({ login: "jj", outcome: plan })).toBe(
      [
        "**OKF sign-off for `jj`**",
        "",
        "Refused:",
        "",
        "- `kb/a.md` has no open draft review comment.",
      ].join("\n")
    );
  });
});
