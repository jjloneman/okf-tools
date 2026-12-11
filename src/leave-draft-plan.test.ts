import { describe, expect, test } from "vitest";

import { BLOB, DRAFT, HEAD_COMMIT, reviewThread } from "#test/review";

import {
  listLeaveCandidates,
  planLeaveDraft,
  wordLeaveDraftComment,
  wordLeaveDraftReply,
} from "./leave-draft-plan.ts";
import { wordComment } from "./review-wording.ts";

/** When the fabricated person asked, after every thread's comment. */
const ASKED_AT = "2026-12-09T12:00:00Z";

/** How to ask again, as a comment's run says it. */
const RETRY = "post the command again";

/** Plan with the defaults: kb/a.md and kb/b.md at `BLOB`, nothing unread. */
function plan(
  params: Partial<Parameters<typeof planLeaveDraft>[0]>
): ReturnType<typeof planLeaveDraft> {
  return planLeaveDraft({
    askedAt: ASKED_AT,
    files: new Map([
      ["kb/a.md", BLOB],
      ["kb/b.md", BLOB],
    ]),
    login: "jj",
    requested: "all",
    retry: RETRY,
    threads: [reviewThread({})],
    unread: new Map(),
    ...params,
  });
}

describe("listLeaveCandidates", () => {
  test("lists each record with a draft thread once, for all", () => {
    // Given - two threads on kb/a.md, one on kb/b.md resolved, one by ann
    const threads = [
      reviewThread({}),
      reviewThread({ id: "T2" }),
      reviewThread({ isResolved: true, path: "kb/b.md" }),
      reviewThread({ editor: "ann", path: "kb/c.md" }),
    ];

    // When/Then - kb/a.md and kb/b.md
    expect(listLeaveCandidates({ requested: "all", threads })).toStrictEqual([
      "kb/a.md",
      "kb/b.md",
    ]);
  });

  test("lists the named records as they are", () => {
    // When/Then - the names, threads or not
    expect(
      listLeaveCandidates({ requested: ["kb/z.md", "kb/a.md"], threads: [] })
    ).toStrictEqual(["kb/z.md", "kb/a.md"]);
  });
});

describe("planLeaveDraft", () => {
  test("leaves every open draft for all, sorted, each thread with its ID", () => {
    // Given - drafts on kb/b.md and kb/a.md, kb/a.md with two threads
    const threads = [
      reviewThread({ path: "kb/b.md" }),
      reviewThread({}),
      reviewThread({ id: "T-a2" }),
    ];

    // When/Then - both, each thread to reply in
    expect(plan({ threads })).toStrictEqual({
      already: [],
      leave: [
        {
          path: "kb/a.md",
          threads: [
            { id: "T-kb/a.md", isNoted: false },
            { id: "T-a2", isNoted: false },
          ],
        },
        { path: "kb/b.md", threads: [{ id: "T-kb/b.md", isNoted: false }] },
      ],
      refused: [],
    });
  });

  test.each([
    {
      description: "this run's note for the same person",
      isNoted: true,
      lastBody:
        "📝 Leaving this record as a draft on purpose, as `jj` asked on the conversation.",
    },
    {
      description: "the note for someone else",
      isNoted: false,
      lastBody:
        "📝 Leaving this record as a draft on purpose, as `ann` asked on the conversation.",
    },
    {
      description: "the note by hand",
      isNoted: false,
      lastBody: "📝 Leaving this record as a draft on purpose. But see X.",
    },
  ])(
    "notes a thread whose last comment is $description: $isNoted",
    ({ isNoted, lastBody }) => {
      // Given - a thread whose last comment is a reply
      const threads = [reviewThread({ lastBody })];

      // When/Then - left, noted only for this run's own note
      expect(plan({ requested: ["kb/a.md"], threads }).leave).toStrictEqual([
        { path: "kb/a.md", threads: [{ id: "T-kb/a.md", isNoted }] },
      ]);
    }
  );

  test("counts a record whose thread at the head is resolved as already left", () => {
    // Given - kb/a.md's thread at its blob, resolved
    const threads = [reviewThread({ isResolved: true })];

    // When/Then - already left, nothing refused
    expect(plan({ requested: ["kb/a.md"], threads })).toStrictEqual({
      already: ["kb/a.md"],
      leave: [],
      refused: [],
    });
  });

  test("counts a record already left as left for all too", () => {
    // Given - kb/a.md left, and kb/b.md's only thread at older text
    const threads = [
      reviewThread({ isResolved: true }),
      reviewThread({ blob: "bbbb", isResolved: true, path: "kb/b.md" }),
    ];

    // When/Then - kb/a.md already left, kb/b.md passed over
    expect(plan({ threads })).toStrictEqual({
      already: ["kb/a.md"],
      leave: [],
      refused: [],
    });
  });

  test.each([
    {
      description: "no thread",
      threads: [],
    },
    {
      description: "a resolved thread at an older blob",
      threads: [reviewThread({ blob: "bbbb", isResolved: true })],
    },
    {
      description: "a resolved thread for a record no longer a draft",
      threads: [reviewThread({ blob: "0", isResolved: true })],
    },
    {
      description: "an open thread someone else started",
      threads: [reviewThread({ editor: "ann" })],
    },
  ])("refuses a record with $description", ({ threads }) => {
    // When/Then - no open draft review comment
    expect(plan({ requested: ["kb/a.md"], threads }).refused).toStrictEqual([
      { path: "kb/a.md", reason: "has no open draft review comment" },
    ]);
  });

  test("refuses a record it couldn't read at the head, with why", () => {
    // When/Then - the read's reason
    expect(
      plan({
        unread: new Map([["kb/a.md", "couldn't be read at the head: 500"]]),
      }).refused
    ).toStrictEqual([
      { path: "kb/a.md", reason: "couldn't be read at the head: 500" },
    ]);
  });

  test("refuses a record that changed after one of its threads", () => {
    // Given - one thread at the head's blob, one at an older blob
    const threads = [
      reviewThread({}),
      reviewThread({ blob: "bbbb", id: "T2" }),
    ];

    // When/Then - refused, so the newer text's thread comes first
    expect(plan({ threads })).toStrictEqual({
      already: [],
      leave: [],
      refused: [
        {
          path: "kb/a.md",
          reason:
            "changed after its review comment was posted; try again once the OKF check on the latest commit has run",
        },
      ],
    });
  });

  test("refuses a record whose thread says the repo blocks drafts", () => {
    // Given - a thread worded for a draft at error
    const blocked = { ...DRAFT, severity: "error" as const };
    const threads = [
      reviewThread({
        commentBody: wordComment({
          blob: BLOB,
          commit: HEAD_COMMIT,
          finding: blocked,
        }),
      }),
    ];

    // When/Then - refused, saying to sign it off
    expect(plan({ threads }).refused).toStrictEqual([
      {
        path: "kb/a.md",
        reason:
          "can't merge as a draft, since this repo blocks drafts with `okf.drafts: block`; sign it off instead",
      },
    ]);
  });

  test("refuses a record a repo blocks even when its thread is resolved", () => {
    // Given - a resolved thread worded for a draft at error
    const blocked = { ...DRAFT, severity: "error" as const };
    const threads = [
      reviewThread({
        commentBody: wordComment({
          blob: BLOB,
          commit: HEAD_COMMIT,
          finding: blocked,
        }),
        isResolved: true,
      }),
    ];

    // When/Then - refused, not counted as left
    expect(plan({ requested: ["kb/a.md"], threads })).toStrictEqual({
      already: [],
      leave: [],
      refused: [
        {
          path: "kb/a.md",
          reason:
            "can't merge as a draft, since this repo blocks drafts with `okf.drafts: block`; sign it off instead",
        },
      ],
    });
  });

  test("refuses a record the head no longer holds", () => {
    // When/Then - gone, not changed
    expect(plan({ files: new Map() }).refused).toStrictEqual([
      {
        path: "kb/a.md",
        reason:
          "isn't at the pull request's head any more, so there's nothing to leave",
      },
    ]);
  });

  test.each([
    { changedAt: "2026-12-09T12:00:00Z", description: "in the same second" },
    { changedAt: "2026-12-09T12:00:01Z", description: "after they asked" },
    { changedAt: undefined, description: "at no time GitHub gave" },
  ])("refuses a record whose comment changed $description", ({ changedAt }) => {
    // Given - the thread's comment changed then
    const threads = [reviewThread({ changedAt })];

    // When/Then - refused, saying to read it, then ask again
    expect(plan({ threads }).refused).toStrictEqual([
      {
        path: "kb/a.md",
        reason:
          "has a review comment posted or edited after you asked, so read it, then post the command again",
      },
    ]);
  });

  test("refuses every record when when they asked isn't a time", () => {
    // When/Then - refused, since nothing reads as before it
    expect(plan({ askedAt: "soon" }).leave).toStrictEqual([]);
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
        notLeft: [
          { path: "kb/b.md", reason: "has no open draft review comment" },
        ],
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
      "- `kb/b.md` has no open draft review comment.",
    ]);
  });

  test("ends with its note after both lists", () => {
    // When - wording a run whose status wasn't posted, with a refusal
    const body = wordLeaveDraftComment({
      login: "jj",
      outcome: {
        left: ["kb/a.md"],
        note: "The OKF drafts status couldn't be posted.",
        notLeft: [{ path: "kb/b.md", reason: "is blocked" }],
      },
    });

    // Then - the note on its own line, after a blank one
    expect(body.split("\n").slice(-3)).toStrictEqual([
      "- `kb/b.md` is blocked.",
      "",
      "The OKF drafts status couldn't be posted.",
    ]);
  });

  test("leaves out the left list when it left nothing", () => {
    // When - wording a run that left nothing
    const body = wordLeaveDraftComment({
      login: "jj",
      outcome: {
        left: [],
        notLeft: [
          { path: "kb/b.md", reason: "has no open draft review comment" },
        ],
      },
    });

    // Then - only what it didn't leave
    expect(body).not.toContain("Left as drafts:");
    expect(body).toContain("Not left as drafts:");
  });
});

describe("wordLeaveDraftReply", () => {
  test("names who asked, linking their comment", () => {
    // When/Then - the note, who, and where
    expect(
      wordLeaveDraftReply({
        login: "jj",
        url: "https://github.com/acme/kb/pull/5#issuecomment-9",
      }).split("\n")
    ).toStrictEqual([
      "📝 Leaving this record as a draft on purpose, as `jj` asked in [this comment](https://github.com/acme/kb/pull/5#issuecomment-9).",
      "",
      "The list of drafts on the conversation, if there is one, shows it after the next CI run.",
    ]);
  });

  test("says on the conversation when the event gave no link", () => {
    // When/Then - no link
    expect(
      wordLeaveDraftReply({ login: "jj", url: undefined }).split("\n")[0]
    ).toBe(
      "📝 Leaving this record as a draft on purpose, as `jj` asked on the conversation."
    );
  });
});
