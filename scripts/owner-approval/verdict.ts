/*
 * Whether the owner has approved a pull request's current head, judged from
 * its reviews as the GitHub API lists them.
 *
 * - Only the owner's reviews count, matched by user ID, since a login can be
 *   renamed and reassigned, and anyone, `github-actions[bot]` included, can
 *   review a public repo's PR.
 *
 * - A `COMMENTED` review neither grants nor revokes the approval; a dismissal
 *   turns the review itself into `DISMISSED`, so it revokes it.
 */

/** The account whose approval counts. */
export type Owner = {
  /**
   * The account's user ID, which never changes.
   *
   * @example 16791848
   */
  id: number;

  /**
   * The account's login, for messages only.
   *
   * @example "jjloneman"
   */
  login: string;
};

/** What the reviews say about the head commit. */
export type Verdict =
  | {
      /**
       * Always `false` when the owner hasn't approved the head.
       *
       * @example false
       */
      isOk: false;

      /**
       * What's missing, and what to do, as one line.
       *
       * @example "Needs jjloneman's approval on abc123; found no review.
       *   Approve the PR to rerun this check."
       */
      reason: string;
    }
  | {
      /**
       * Always `true` when the owner approved the head.
       *
       * @example true
       */
      isOk: true;

      /**
       * The approval, as one line.
       *
       * @example "jjloneman approved abc123."
       */
      line: string;
    };

/** A review state that grants or revokes the approval. */
type DecidingState = keyof typeof FOUND_BY_STATE;

/** One deciding review, narrowed to the fields the verdict reads. */
type Review = {
  /** The commit the review was made on. @example "abc123" */
  commitId: string;

  /** The review's ID, which breaks ties in time. @example 42 */
  id: number;

  /** The review's state. @example "APPROVED" */
  state: DecidingState;

  /** When it was submitted, in ISO 8601 UTC. @example "2026-12-10T22:41:04Z" */
  submittedAt: string;

  /** The reviewer's user ID. @example 16791848 */
  userId: number;
};

/**
 * How the latest deciding review reads in a reason, by its state: the states
 * that grant or revoke the approval, since `COMMENTED` does neither.
 */
const FOUND_BY_STATE = {
  APPROVED: "an approval of an older commit",
  CHANGES_REQUESTED: "a request for changes",
  DISMISSED: "a dismissed review",
} as const;

/** Judge whether the owner's latest deciding review approves the head. */
export function judgeApproval({
  head,
  owner,
  reviews,
}: {
  /** The PR's current head commit. @example "abc123" */
  head: string;

  /** The account whose approval counts. @example `{ id: 1, login: "a" }` */
  owner: Owner;

  /** The PR's reviews, as the API lists them. @example `[]` */
  reviews: unknown[];
}): Verdict {
  let latest: Review | undefined;

  for (const item of reviews) {
    const review = readDecidingReview(item);

    if (
      review?.userId === owner.id &&
      (latest === undefined || isLater({ candidate: review, than: latest }))
    ) {
      latest = review;
    }
  }

  if (latest?.state === "APPROVED" && latest.commitId === head) {
    return { isOk: true, line: `${owner.login} approved ${head}.` };
  }

  const found =
    latest === undefined ? "no review" : FOUND_BY_STATE[latest.state];

  return {
    isOk: false,
    reason: `Needs ${owner.login}'s approval on ${head}; found ${found}. Approve the PR to rerun this check.`,
  };
}

/** Whether a review state grants or revokes the approval. */
function isDecidingState(state: string): state is DecidingState {
  return Object.hasOwn(FOUND_BY_STATE, state);
}

/**
 * Whether one review came after another.
 *
 * - Submission times are the API's ISO 8601 UTC strings, all in one format,
 *   so they compare as text.
 *
 * - The review ID breaks a tie within a second, on the assumption, not
 *   checked against GitHub's docs, that a later review gets a higher ID.
 */
function isLater({
  candidate,
  than,
}: {
  /** The review that may be later. @example `{ id: 2, … }` */
  candidate: Review;

  /** The latest review so far. @example `{ id: 1, … }` */
  than: Review;
}): boolean {
  if (candidate.submittedAt === than.submittedAt) {
    return candidate.id > than.id;
  }

  return candidate.submittedAt > than.submittedAt;
}

/**
 * Narrow one listed review, or `undefined` when it lacks a field or doesn't
 * decide.
 */
function readDecidingReview(item: unknown): Review | undefined {
  if (typeof item !== "object" || item === null) {
    return undefined;
  }

  const {
    commit_id: commitId,
    id,
    state,
    submitted_at: submittedAt,
    user,
  }: Record<string, unknown> = { ...item };

  const userId =
    typeof user === "object" && user !== null && "id" in user
      ? user.id
      : undefined;

  if (
    typeof commitId !== "string" ||
    typeof id !== "number" ||
    typeof state !== "string" ||
    !isDecidingState(state) ||
    typeof submittedAt !== "string" ||
    typeof userId !== "number"
  ) {
    return undefined;
  }

  return { commitId, id, state, submittedAt, userId };
}
