import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";

import type { ReviewThread } from "./review-plan.ts";

import {
  listCandidates,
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

/** When the run started, after every thread's comment by default, and how to ask again. */
const TIMES = { askedAt: "2026-11-30T12:00:00Z", retry: "start a new run" };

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
    commit: HEAD_COMMIT,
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
      unread: new Map(),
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
      sign: [{ commit: HEAD_COMMIT, path: "kb/a.md" }],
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
      unread: new Map(),
    });

    // Then - both signed, sorted, and the third refused
    expect(plan).toStrictEqual({
      refused: [
        { path: "kb/c.md", reason: "has no open draft review comment" },
      ],
      sign: [
        { commit: HEAD_COMMIT, path: "kb/a.md" },
        { commit: HEAD_COMMIT, path: "kb/b.md" },
      ],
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
      unread: new Map(),
    });

    // Then - signed by the current thread
    expect(plan).toStrictEqual({
      refused: [],
      sign: [{ commit: HEAD_COMMIT, path: "kb/a.md" }],
    });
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
      unread: new Map(),
    });

    // Then - refused, asking for a new run
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/a.md",
          reason:
            "has a review comment posted or edited after you asked, so read it, then start a new run",
        },
      ],
      sign: [],
    });
  });
});

describe("planSignOff's unread records", () => {
  test("refuses a record it couldn't read for that, in the order asked for", () => {
    // Given - two current threads, one on a record that couldn't be read
    const threads = [
      thread({ blob: "aaaa", path: "kb/a.md" }),
      thread({ blob: "bbbb", path: "kb/b.md" }),
    ];

    // When - asked for both, and one with no thread
    const plan = planSignOff({
      ...TIMES,
      files: FILES,
      requested: ["kb/c.md", "kb/b.md", "kb/a.md"],
      threads,
      unread: new Map([["kb/b.md", "couldn't be read at the head: `500`"]]),
    });

    // Then - the unread one refused for the read, after the one with no thread
    expect(plan).toStrictEqual({
      refused: [
        { path: "kb/c.md", reason: "has no open draft review comment" },
        { path: "kb/b.md", reason: "couldn't be read at the head: `500`" },
      ],
      sign: [{ commit: HEAD_COMMIT, path: "kb/a.md" }],
    });
  });
});

describe("planSignOff's comment commits", () => {
  test("refuses a record whose comment names no commit, from an older OKF check", () => {
    // Given - a current thread an older okf-check wrote, and one this one did
    const threads = [
      { ...thread({ blob: "aaaa", path: "kb/a.md" }), commit: undefined },
      thread({ blob: "bbbb", path: "kb/b.md" }),
    ];

    // When - asked for both
    const plan = planSignOff({
      ...TIMES,
      files: FILES,
      requested: "all",
      threads,
      unread: new Map(),
    });

    // Then - the older one refused, saying to run the check again
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/a.md",
          reason:
            "has a review comment from an older OKF check, which doesn't say what commit it was written for; run the OKF check on this pull request again, and if that doesn't fix it, update `okf-check.yml` to the release `okf-sign-off.yml` runs",
        },
      ],
      sign: [{ commit: HEAD_COMMIT, path: "kb/b.md" }],
    });
  });

  test("carries each record's own comment commit, sorted by path", () => {
    // Given - two threads written for different commits
    const threads = [
      { ...thread({ blob: "bbbb", path: "kb/b.md" }), commit: "b".repeat(40) },
      { ...thread({ blob: "aaaa", path: "kb/a.md" }), commit: "a".repeat(40) },
    ];

    // When - asked for both, in reverse
    const plan = planSignOff({
      ...TIMES,
      files: FILES,
      requested: ["kb/b.md", "kb/a.md"],
      threads,
      unread: new Map(),
    });

    // Then - each with its own commit, sorted
    expect(plan.sign).toStrictEqual([
      { commit: "a".repeat(40), path: "kb/a.md" },
      { commit: "b".repeat(40), path: "kb/b.md" },
    ]);
  });
});

describe("listCandidates", () => {
  test.each([
    {
      description: "every open draft's record, once, for all",
      expected: ["kb/a.md", "kb/b.md"],
      requested: "all" as const,
    },
    {
      description: "only the records asked for",
      expected: ["kb/b.md"],
      requested: ["kb/b.md", "kb/z.md"],
    },
  ])("lists $description", ({ expected, requested }) => {
    // Given - open drafts on two records, one twice, and a resolved one
    const threads = [
      thread({ blob: "aaaa", path: "kb/a.md" }),
      thread({ blob: "old", path: "kb/a.md" }),
      thread({ blob: "bbbb", path: "kb/b.md" }),
      thread({ blob: "cccc", isResolved: true, path: "kb/c.md" }),
    ];

    // When/Then - the records a sign-off could sign
    expect(listCandidates({ requested, threads })).toStrictEqual(expected);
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
      reason: "Name the records, or all.",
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
    // Given - an outcome with both, one path holding a backtick
    const plan = {
      refused: [
        { path: "kb/`b`.md", reason: "has no open draft review comment" },
      ],
      signed: { commit: "c0ff", paths: ["kb/a.md"] },
    };

    // When/Then - both lists, naming the commit
    expect(wordSignOffComment({ login: "jj", outcome: plan })).toBe(
      [
        "**OKF sign-off for `jj`**",
        "",
        "Signed off in c0ff:",
        "",
        "- `kb/a.md`",
        "",
        "Refused:",
        "",
        "- ``kb/`b`.md`` has no open draft review comment.",
      ].join("\n")
    );
  });

  test("says why it signed nothing, then what it refused", () => {
    // Given - an outcome that failed at the commit
    const plan = {
      failure: "Couldn't commit.",
      refused: [
        { path: "kb/a.md", reason: "has no open draft review comment" },
      ],
      signed: undefined,
    };

    // When/Then - the failure, then the refusals
    expect(wordSignOffComment({ login: "jj", outcome: plan })).toBe(
      [
        "**OKF sign-off for `jj`**",
        "",
        "Nothing was signed off. Couldn't commit.",
        "",
        "Refused:",
        "",
        "- `kb/a.md` has no open draft review comment.",
      ].join("\n")
    );
  });

  test("lists only what it refused when it signed nothing", () => {
    // Given - an outcome that signed nothing
    const plan = {
      refused: [
        { path: "kb/a.md", reason: "has no open draft review comment" },
      ],
      signed: undefined,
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
