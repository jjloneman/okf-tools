import { describe, expect, test } from "vitest";

import { judgeApproval, type Owner, type Verdict } from "./verdict.ts";

/** A fabricated owner. */
const OWNER: Owner = { id: 1001, login: "owner" };

/** The PR's fabricated current head. */
const HEAD = "a".repeat(40);

/** A fabricated older commit of the PR. */
const OLD = "b".repeat(40);

/** The user ID of `github-actions[bot]`. */
const BOT_ID = 41_898_282;

/** Each review's ID, counted up so every fabricated review has its own. */
let nextId = 1;

/** A listed review, as the API gives it, from the fields a row sets. */
function review({
  commit = HEAD,
  login = OWNER.login,
  state,
  time,
  userId = OWNER.id,
}: {
  /** The commit it was made on. @example HEAD */
  commit?: string;

  /** The reviewer's login. @example "owner" */
  login?: string;

  /** The review's state. @example "APPROVED" */
  state: string;

  /** The minute it was submitted, on a fabricated day. @example 5 */
  time: number;

  /** The reviewer's user ID. @example 1001 */
  userId?: number;
}): Record<string, unknown> {
  nextId += 1;

  return {
    commit_id: commit,
    id: nextId,
    state,
    submitted_at: `2026-12-10T10:${String(time).padStart(2, "0")}:00Z`,
    user: { id: userId, login },
  };
}

/** The verdict when the owner approved the head. */
const APPROVED: Verdict = { isOk: true, line: `owner approved ${HEAD}.` };

/** The verdict when the reviews found `found` instead of an approval. */
function missing(found: string): Verdict {
  return {
    isOk: false,
    reason: `Needs owner's approval on ${HEAD}; found ${found}. Approve the PR to rerun this check.`,
  };
}

describe("judgeApproval", () => {
  test.each([
    { description: "no reviews", expected: missing("no review"), reviews: [] },
    {
      description: "the owner's approval of the head",
      expected: APPROVED,
      reviews: [review({ state: "APPROVED", time: 1 })],
    },
    {
      description: "the owner's approval of an older commit",
      expected: missing("an approval of an older commit"),
      reviews: [review({ commit: OLD, state: "APPROVED", time: 1 })],
    },
    {
      description: "an approval, then a comment",
      expected: APPROVED,
      reviews: [
        review({ state: "APPROVED", time: 1 }),
        review({ state: "COMMENTED", time: 2 }),
      ],
    },
    {
      description: "an approval, then a request for changes",
      expected: missing("a request for changes"),
      reviews: [
        review({ state: "APPROVED", time: 1 }),
        review({ state: "CHANGES_REQUESTED", time: 2 }),
      ],
    },
    {
      description: "an approval dismissed in place",
      expected: missing("a dismissed review"),
      reviews: [review({ state: "DISMISSED", time: 1 })],
    },
    {
      description: "a request for changes, then an approval",
      expected: APPROVED,
      reviews: [
        review({ state: "CHANGES_REQUESTED", time: 1 }),
        review({ state: "APPROVED", time: 2 }),
      ],
    },
    {
      description: "github-actions[bot]'s approval",
      expected: missing("no review"),
      reviews: [
        review({
          login: "github-actions[bot]",
          state: "APPROVED",
          time: 1,
          userId: BOT_ID,
        }),
      ],
    },
    {
      description: "another user's approval",
      expected: missing("no review"),
      reviews: [
        review({ login: "someone", state: "APPROVED", time: 1, userId: 7 }),
      ],
    },
    {
      description: "the owner's login on another user ID",
      expected: missing("no review"),
      reviews: [review({ state: "APPROVED", time: 1, userId: 7 })],
    },
    {
      description: "reviews listed out of time order",
      expected: APPROVED,
      reviews: [
        review({ state: "APPROVED", time: 2 }),
        review({ state: "CHANGES_REQUESTED", time: 1 }),
      ],
    },
    {
      description: "a review from a deleted account beside an approval",
      expected: APPROVED,
      reviews: [
        review({ state: "APPROVED", time: 1 }),
        { ...review({ state: "CHANGES_REQUESTED", time: 2 }), user: null },
      ],
    },
    {
      description: "a pending review, with no submission time",
      expected: missing("no review"),
      reviews: [
        { ...review({ state: "PENDING", time: 1 }), submitted_at: undefined },
      ],
    },
    {
      description: "a list item that isn't a review",
      expected: missing("no review"),
      reviews: [null, "APPROVED", { id: 3 }],
    },
    {
      description:
        "an approval, then a request for changes, then that request dismissed",
      expected: missing("a dismissed review"),
      reviews: [
        review({ state: "APPROVED", time: 1 }),
        review({ state: "DISMISSED", time: 2 }),
      ],
    },
    {
      description: "an approval of the head, then one of an older commit",
      expected: missing("an approval of an older commit"),
      reviews: [
        review({ state: "APPROVED", time: 1 }),
        review({ commit: OLD, state: "APPROVED", time: 2 }),
      ],
    },
  ])("$description", ({ expected, reviews }) => {
    // Given - the PR's reviews, as the API lists them

    // When - judging them against the head
    const verdict = judgeApproval({ head: HEAD, owner: OWNER, reviews });

    // Then - the verdict the latest deciding review gives
    expect(verdict).toStrictEqual(expected);
  });

  test.each([
    {
      description: "the approval has the higher ID",
      expected: APPROVED,
      ids: { approved: 20, requested: 10 },
    },
    {
      description: "the request for changes has the higher ID",
      expected: missing("a request for changes"),
      ids: { approved: 10, requested: 20 },
    },
  ])(
    "breaks a tie in time by review ID, when $description",
    ({ expected, ids }) => {
      // Given - an approval and a request for changes in the same second
      const reviews = [
        { ...review({ state: "APPROVED", time: 1 }), id: ids.approved },
        {
          ...review({ state: "CHANGES_REQUESTED", time: 1 }),
          id: ids.requested,
        },
      ];

      // When - judging them against the head
      const verdict = judgeApproval({ head: HEAD, owner: OWNER, reviews });

      // Then - the later ID decides
      expect(verdict).toStrictEqual(expected);
    }
  );
});
