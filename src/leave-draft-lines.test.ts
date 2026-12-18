import { describe, expect, test } from "vitest";

import { HEAD_COMMIT } from "#test/review";

import type { DraftAnchor } from "./sign-off-history.ts";

import {
  listLineCandidates,
  planLineLeave,
  wordLeaveDraftComment,
} from "./leave-draft-lines.ts";

/** When the person asked, after every line was shown by default. */
const ASKED_AT = "2026-11-30T12:00:00Z";

/** Each record's blob at the head. */
const FILES: ReadonlyMap<string, string> = new Map([
  ["kb/a.md", "aaaa"],
  ["kb/b.md", "bbbb"],
]);

/** Who left a record, and with which comment. */
const LEFT_BY = { commentId: 9, login: "ann" };

/** The sign-off comment's line for a record, over a current default. */
function anchor(
  params: {
    /** The record. @example "kb/a.md" */
    path: string;
  } & Partial<DraftAnchor>
): [string, DraftAnchor] {
  return [
    params.path,
    {
      blob: FILES.get(params.path) ?? "ffff",
      commit: HEAD_COMMIT,
      leftAt: undefined,
      shownAt: "2026-11-30T10:00:00Z",
      ...params,
    },
  ];
}

/** Plan over the defaults, with the lines and records given. */
function plan(params: {
  /** The comment's lines. @example `[anchor({ path: "kb/a.md" })]` */
  anchors: [string, DraftAnchor][];

  /** The records asked for. @example "all" */
  requested?: "all" | string[];

  /** Why each unread record wasn't read. @example `new Map()` */
  unread?: ReadonlyMap<string, string>;
}): ReturnType<typeof planLineLeave> {
  const { anchors, requested = "all", unread = new Map() } = params;

  return planLineLeave({
    anchors: new Map(anchors),
    askedAt: ASKED_AT,
    files: FILES,
    requested,
    retry: "post the command again",
    unread,
  });
}

describe("listLineCandidates", () => {
  test.each([
    {
      description: "every listed record, for all",
      expected: ["kb/a.md"],
      requested: "all" as const,
    },
    {
      description: "each record named, listed or not",
      expected: ["kb/z.md", "kb/a.md"],
      requested: ["kb/z.md", "kb/a.md"],
    },
  ])("lists $description", ({ expected, requested }) => {
    // Given - one listed record
    const anchors = new Map([anchor({ path: "kb/a.md" })]);

    // When/Then - the records to read at the head
    expect(listLineCandidates({ anchors, requested })).toStrictEqual(expected);
  });
});

describe("planLineLeave", () => {
  test("leaves each current line shown before the person asked, sorted", () => {
    // When - all is asked for
    const result = plan({
      anchors: [anchor({ path: "kb/b.md" }), anchor({ path: "kb/a.md" })],
    });

    // Then - both left, in order
    expect(result).toStrictEqual({
      already: [],
      leave: ["kb/a.md", "kb/b.md"],
      refused: [],
    });
  });

  test("counts a line that already says left as left already", () => {
    // When - a left line is asked for
    const result = plan({
      anchors: [anchor({ left: LEFT_BY, path: "kb/a.md" })],
    });

    // Then - already left, nothing to write
    expect(result).toStrictEqual({
      already: ["kb/a.md"],
      leave: [],
      refused: [],
    });
  });

  test.each([
    {
      anchors: [],
      description: "a record the comment doesn't list",
      reason: 'isn\'t marked "not verified" in the sign-off comment',
      unread: new Map<string, string>(),
    },
    {
      anchors: [anchor({ isBlocked: true, path: "kb/a.md" })],
      description: "a record in a repo that blocks drafts",
      reason:
        "can't merge as a draft, since this repo blocks drafts with `drafts: block` in its okf config; verify it instead",
      unread: new Map<string, string>(),
    },
    {
      anchors: [anchor({ path: "kb/a.md" })],
      description: "a record it couldn't read at the head",
      reason: "couldn't be read at the head: `500`",
      unread: new Map([["kb/a.md", "couldn't be read at the head: `500`"]]),
    },
    {
      anchors: [anchor({ blob: "0000", path: "kb/a.md" })],
      description: "a record that changed after its line",
      reason:
        "changed after the sign-off comment listed it; try again once the OKF check on the latest commit has run",
      unread: new Map<string, string>(),
    },
    {
      anchors: [anchor({ path: "kb/a.md", shownAt: "2026-11-30T12:00:00Z" })],
      description: "a line shown in the second the person asked",
      reason:
        "was listed in the sign-off comment after you asked, so read it, then post the command again",
      unread: new Map<string, string>(),
    },
    {
      anchors: [anchor({ path: "kb/a.md", shownAt: undefined })],
      description: "a line shown at a time it doesn't know",
      reason:
        "was listed in the sign-off comment after you asked, so read it, then post the command again",
      unread: new Map<string, string>(),
    },
  ])("refuses $description", ({ anchors, reason, unread }) => {
    // When - the record is named
    const result = plan({ anchors, requested: ["kb/a.md"], unread });

    // Then - refused, and why
    expect(result).toStrictEqual({
      already: [],
      leave: [],
      refused: [{ path: "kb/a.md", reason }],
    });
  });

  test("refuses a record no longer at the head", () => {
    // When - a listed record the head no longer holds is named
    const result = plan({
      anchors: [anchor({ path: "kb/gone.md" })],
      requested: ["kb/gone.md"],
    });

    // Then - nothing to leave
    expect(result.refused).toStrictEqual([
      {
        path: "kb/gone.md",
        reason:
          "isn't at the pull request's head any more, so there's nothing to leave",
      },
    ]);
  });
});

describe("wordLeaveDraftComment", () => {
  test("words a refusal of the whole run on one line", () => {
    // When/Then - the heading, then why
    expect(
      wordLeaveDraftComment({
        login: "jj",
        outcome: "Name the records, or all.",
      })
    ).toBe("**OKF leave-draft for `jj`**: refused. Name the records, or all.");
  });

  test("lists what it left, then what it didn't, each set as code", () => {
    // When - wording a run that left one and refused one
    const body = wordLeaveDraftComment({
      login: "jj",
      outcome: {
        left: ["kb/a.md"],
        notLeft: [{ path: "kb/b.md", reason: "isn't listed as ready" }],
      },
    });

    // Then - both lists
    expect(body.split("\n")).toStrictEqual([
      "**OKF leave-draft for `jj`**",
      "",
      "Left as drafts:",
      "",
      "- `kb/a.md`",
      "",
      "Not left as drafts:",
      "",
      "- `kb/b.md` isn't listed as ready.",
    ]);
  });

  test("ends with its note after both lists", () => {
    // When - wording a run whose status wasn't posted, with a refusal
    const body = wordLeaveDraftComment({
      login: "jj",
      outcome: {
        left: ["kb/a.md"],
        note: "The ⏳ OKF drafts status couldn't be posted.",
        notLeft: [{ path: "kb/b.md", reason: "is blocked" }],
      },
    });

    // Then - the note on its own line, after a blank one
    expect(body.split("\n").slice(-3)).toStrictEqual([
      "- `kb/b.md` is blocked.",
      "",
      "The ⏳ OKF drafts status couldn't be posted.",
    ]);
  });

  test("leaves out the left list when it left nothing", () => {
    // When - wording a run that left nothing
    const body = wordLeaveDraftComment({
      login: "jj",
      outcome: {
        left: [],
        notLeft: [{ path: "kb/b.md", reason: "isn't listed as ready" }],
      },
    });

    // Then - only what it didn't leave
    expect(body).not.toContain("Left as drafts:");
    expect(body).toContain("Not left as drafts:");
  });

  test("ends with its note right after the left list when nothing was refused", () => {
    // When - wording a run that left one, whose status wasn't posted
    const body = wordLeaveDraftComment({
      login: "jj",
      outcome: {
        left: ["kb/a.md"],
        note: "The ⏳ OKF drafts status couldn't be posted.",
        notLeft: [],
      },
    });

    // Then - the note after the left list's own blank line
    expect(body.split("\n").slice(-3)).toStrictEqual([
      "- `kb/a.md`",
      "",
      "The ⏳ OKF drafts status couldn't be posted.",
    ]);
  });
});
