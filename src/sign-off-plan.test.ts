import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";
import { anchor, FILES, TIMES } from "#test/sign-off-plan";

import {
  listCandidates,
  planSignOff,
  readRequestedPaths,
  wordSignOffComment,
} from "./sign-off-plan.ts";

/** Why a record the sign-off comment doesn't list is refused. */
const NOT_LISTED = "isn't listed as ready to sign off in the sign-off comment";

describe("planSignOff", () => {
  test("signs every record whose line is current, for all", () => {
    // Given - one current line, and one outdated
    const anchors = new Map([
      anchor({ blob: "aaaa", path: "kb/a.md" }),
      anchor({ blob: "old", path: "kb/b.md" }),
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

    // Then - the current one signed, the outdated one refused
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/b.md",
          reason:
            "changed after the sign-off comment listed it; try again once the OKF check on the latest commit has run",
        },
      ],
      sign: [{ commit: HEAD_COMMIT, path: "kb/a.md" }],
    });
  });

  test("signs the named records it can, sorted, and refuses one with no line", () => {
    // Given - two current lines
    const anchors = new Map([
      anchor({ blob: "aaaa", path: "kb/a.md" }),
      anchor({ blob: "bbbb", path: "kb/b.md" }),
    ]);

    // When - asked for both, out of order, and one with no line
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: ["kb/b.md", "kb/c.md", "kb/a.md"],
      threads: [],
      unread: new Map(),
    });

    // Then - both signed, sorted, and the third refused
    expect(plan).toStrictEqual({
      refused: [{ path: "kb/c.md", reason: NOT_LISTED }],
      sign: [
        { commit: HEAD_COMMIT, path: "kb/a.md" },
        { commit: HEAD_COMMIT, path: "kb/b.md" },
      ],
    });
  });

  test("carries each record's own line commit, sorted by path", () => {
    // Given - two lines written for different commits
    const anchors = new Map([
      anchor({ blob: "aaaa", commit: "a".repeat(40), path: "kb/a.md" }),
      anchor({ blob: "bbbb", commit: "b".repeat(40), path: "kb/b.md" }),
    ]);

    // When - asked for both, in reverse
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: ["kb/b.md", "kb/a.md"],
      threads: [],
      unread: new Map(),
    });

    // Then - each with its own commit, sorted
    expect(plan.sign).toStrictEqual([
      { commit: "a".repeat(40), path: "kb/a.md" },
      { commit: "b".repeat(40), path: "kb/b.md" },
    ]);
  });
});

describe("planSignOff's times", () => {
  test.each([
    { at: "2026-11-30T12:00:01Z", description: "after the run started" },
    {
      at: "2026-11-30T12:00:00Z",
      description: "in the second the run started",
    },
    { at: undefined, description: "at a time it doesn't know" },
  ])("refuses a record whose line was shown $description", ({ at }) => {
    // Given - the line's time
    const [path, line] = anchor({ blob: "aaaa", path: "kb/a.md" });
    const anchors = new Map([[path, { ...line, shownAt: at }]]);

    // When - asked for it
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: ["kb/a.md"],
      threads: [],
      unread: new Map(),
    });

    // Then - refused, asking for a new run
    expect(plan).toStrictEqual({
      refused: [
        {
          path: "kb/a.md",
          reason:
            "was listed in the sign-off comment after you asked, so read it, then start a new run",
        },
      ],
      sign: [],
    });
  });
});

describe("planSignOff's unread records", () => {
  test("refuses a record it couldn't read for that, in the order asked for", () => {
    // Given - two current lines, one on a record that couldn't be read
    const anchors = new Map([
      anchor({ blob: "aaaa", path: "kb/a.md" }),
      anchor({ blob: "bbbb", path: "kb/b.md" }),
    ]);

    // When - asked for both, and one with no line
    const plan = planSignOff({
      ...TIMES,
      anchors,
      files: FILES,
      requested: ["kb/c.md", "kb/b.md", "kb/a.md"],
      threads: [],
      unread: new Map([["kb/b.md", "couldn't be read at the head: `500`"]]),
    });

    // Then - the unread one refused for the read, after the one with no line
    expect(plan).toStrictEqual({
      refused: [
        { path: "kb/c.md", reason: NOT_LISTED },
        { path: "kb/b.md", reason: "couldn't be read at the head: `500`" },
      ],
      sign: [{ commit: HEAD_COMMIT, path: "kb/a.md" }],
    });
  });
});

describe("listCandidates", () => {
  test.each([
    {
      description: "every listed record, for all",
      expected: ["kb/a.md", "kb/b.md"],
      requested: "all" as const,
    },
    {
      description: "only the listed records asked for",
      expected: ["kb/b.md"],
      requested: ["kb/b.md", "kb/z.md"],
    },
    {
      description: "a left record, when named",
      expected: ["kb/c.md"],
      requested: ["kb/c.md"],
    },
  ])("lists $description", ({ expected, requested }) => {
    // Given - lines for two records, and one left
    const anchors = new Map([
      anchor({ blob: "aaaa", path: "kb/a.md" }),
      anchor({ blob: "bbbb", path: "kb/b.md" }),
      anchor({
        blob: "cccc",
        leftAt: "2026-11-30T11:00:00Z",
        path: "kb/c.md",
      }),
    ]);

    // When/Then - the records a sign-off could sign
    expect(listCandidates({ anchors, requested })).toStrictEqual(expected);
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
      refused: [{ path: "kb/`b`.md", reason: NOT_LISTED }],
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
        `- \`\`kb/\`b\`.md\`\` ${NOT_LISTED}.`,
      ].join("\n")
    );
  });

  test("says why it signed nothing, then what it refused", () => {
    // Given - an outcome that failed at the commit
    const plan = {
      failure: "Couldn't commit.",
      refused: [{ path: "kb/a.md", reason: NOT_LISTED }],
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
        `- \`kb/a.md\` ${NOT_LISTED}.`,
      ].join("\n")
    );
  });

  test("lists only what it refused when it signed nothing", () => {
    // Given - an outcome that signed nothing
    const plan = {
      refused: [{ path: "kb/a.md", reason: NOT_LISTED }],
      signed: undefined,
    };

    // When/Then - the refusals alone
    expect(wordSignOffComment({ login: "jj", outcome: plan })).toBe(
      [
        "**OKF sign-off for `jj`**",
        "",
        "Refused:",
        "",
        `- \`kb/a.md\` ${NOT_LISTED}.`,
      ].join("\n")
    );
  });
});
