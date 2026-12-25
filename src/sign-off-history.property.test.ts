/*
 * Property tests for `readAnchorLines`: generate what each revision of a
 * comment lists for each record, write the texts from that, and check each
 * line's times against the ones the generated lists give.
 *
 * - The expected times come from the generated lists alone, one record at a
 *   time, and never from the texts read back, so a scan one record's walk
 *   shares with another's can't hide in both sides.
 *
 * - Every revision is the bot's, so the comment is always trusted; what
 *   makes one untrusted is `sign-off-history.test.ts`'s.
 *
 * - The seed is fixed so CI is deterministic; a failure prints its seed and
 *   path, which `RUN_OPTIONS` takes to replay it.
 */

import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { bodyOf } from "#test/sign-off-lines";

import { type CommentHistory, readAnchorLines } from "./sign-off-history.ts";
import {
  type DraftLine,
  formatDraftLine,
  formatHeadLine,
  formatListedLine,
} from "./sign-off-lines.ts";

/**
 * What a revision does to a record's listing: keeps it, changes one thing
 * about it, lists it only, replaces it with a new one, or lists it no more.
 */
type Change =
  | "blob"
  | "commit"
  | "isRenewal"
  | "keep"
  | "leftBy"
  | "listed"
  | "none"
  | Listing;

/** What one revision lists for one record. */
type Listing = {
  /** The record's blob. @example "aaaa" */
  blob: string;

  /** The commit its line names. @example "cccc…" */
  commit: string;

  /** Whether it's only listed, so not ready to sign off. @example true */
  isListed: boolean;

  /** Whether its line is a renewal's. @example true */
  isRenewal: boolean;

  /** Whether its line is written twice, at another blob. @example true */
  isTwice: boolean;

  /** The comment that left it as a draft, if any. @example 1 */
  leftBy: number | undefined;
};

/** One revision of the comment, as generated. */
type RevisionModel = {
  /** When it was made, if GitHub says. @example "2026-12-10T10:00:01Z" */
  at: string | undefined;

  /** Whether its text has the head line. @example true */
  hasHead: boolean;

  /** What it lists for each record, by position in `PATHS`. @example [] */
  listings: readonly (Listing | undefined)[];
};

/** The records a comment may list, one needing percent-encoding. */
const PATHS = ["kb/a.md", "kb/b c.md", "kb/é.md", "kb/d.md"];

/** A fabricated SHA-1 commit, the head every text is as of. */
const HEAD = "c".repeat(40);

/** The commits a line may name: a SHA-1 and a SHA-256. */
const COMMITS = [HEAD, "d".repeat(64)];

/** When a comment with no revisions was posted. */
const CREATED_AT = "2026-12-10T09:00:00Z";

/** A revision that lists no record, for a history generated empty. */
const NOTHING_LISTED: RevisionModel = {
  at: CREATED_AT,
  hasHead: true,
  listings: [],
};

/**
 * Runs per property, and the seed that makes them repeatable.
 *
 * - To replay a failure, add the `seed` and `path` it printed here.
 */
const RUN_OPTIONS = { numRuns: 500, seed: 545 };

/** What a revision lists for a record it lists anew, ready to sign off. */
const LISTING_ARB: fc.Arbitrary<Listing> = fc.record({
  blob: fc.constantFrom("aaaa", "bbbb"),
  commit: fc.constantFrom(...COMMITS),
  isListed: fc.constant(false),
  isRenewal: fc.boolean(),
  isTwice: fc.boolean(),
  leftBy: fc.constantFrom(undefined, undefined, 1, 2),
});

/**
 * What a revision does to the listing before it: keeps it, changes one thing
 * about it, lists it only, lists the record anew, or lists it no more.
 */
const CHANGE_ARB: fc.Arbitrary<Change> = fc.oneof(
  { arbitrary: fc.constant<Change>("keep"), weight: 5 },
  {
    arbitrary: fc.constantFrom<Change>(
      "blob",
      "commit",
      "isRenewal",
      "leftBy",
      "listed"
    ),
    weight: 4,
  },
  { arbitrary: LISTING_ARB, weight: 2 },
  { arbitrary: fc.constant<Change>("none"), weight: 1 }
);

/**
 * A comment's revisions, newest first: each mostly keeps what the one before
 * listed for a record, so runs of several revisions form, and each is made in
 * the same second as the one before or later.
 */
const REVISIONS_ARB: fc.Arbitrary<RevisionModel[]> = fc
  .array(
    fc.record({
      changes: fc.array(CHANGE_ARB, {
        maxLength: PATHS.length,
        minLength: PATHS.length,
      }),
      hasHead: fc.nat({ max: 9 }).map((roll) => roll > 0),
      hasTime: fc.nat({ max: 9 }).map((roll) => roll > 0),
      seconds: fc.constantFrom(0, 0, 1, 2),
    }),
    { maxLength: 8 }
  )
  .map((steps) => {
    const oldestFirst: RevisionModel[] = [];
    let listings: readonly (Listing | undefined)[] = PATHS.map(() => undefined);
    let second = 0;

    for (const step of steps) {
      listings = listings.map((before, index) =>
        applyChange({ before, change: step.changes[index] ?? "keep" })
      );

      second += step.seconds;

      oldestFirst.push({
        at: step.hasTime
          ? `2026-12-10T10:00:${String(second).padStart(2, "0")}Z`
          : undefined,
        hasHead: step.hasHead,
        listings,
      });
    }

    return oldestFirst.reverse();
  });

/** What a revision lists for a record, from the one before and a change. */
function applyChange(params: {
  /** What the revision before listed. @example `{ blob: "aaaa", … }` */
  before: Listing | undefined;

  /** The change. @example "blob" */
  change: Change;
}): Listing | undefined {
  const { before, change } = params;

  if (typeof change !== "string") {
    return change;
  }

  if (before === undefined || change === "none") {
    return undefined;
  }

  // A line only listed is ready again unless this change lists it so.
  const ready = { ...before, isListed: false };

  switch (change) {
    case "blob": {
      return { ...ready, blob: ready.blob === "aaaa" ? "bbbb" : "aaaa" };
    }

    case "commit": {
      return {
        ...ready,
        commit: String(COMMITS.find((commit) => commit !== ready.commit)),
      };
    }

    case "isRenewal": {
      return { ...ready, isRenewal: !ready.isRenewal };
    }

    case "keep": {
      return ready;
    }

    case "leftBy": {
      return { ...ready, leftBy: ready.leftBy === 1 ? 2 : 1 };
    }

    case "listed": {
      return { ...ready, isListed: true };
    }
  }
}

/**
 * When the lists say a record's line was first shown, in the newest unbroken
 * run of revisions that list it ready to sign off and pass the test: the
 * oldest one's time, or the comment's own when it was never edited.
 */
function expectTime(params: {
  /** When the comment was posted. @example "2026-12-10T09:00:00Z" */
  createdAt: string;

  /** Whether a revision's listing continues the run. @example `() => true` */
  isSame: (then: Listing) => boolean;

  /** The revisions, newest first. @example [] */
  models: readonly RevisionModel[];

  /** The record's position in `PATHS`. @example 0 */
  position: number;
}): string | undefined {
  const { createdAt, isSame, models, position } = params;

  // A comment never edited shows its lines from its post.
  if (models.length === 0) {
    return createdAt;
  }

  const run = models.findIndex((model) => {
    const then = model.listings[position];

    return then === undefined || then.isListed || !isSame(then);
  });
  const held = run === -1 ? models : models.slice(0, run);

  return held.at(-1)?.at;
}

/** A record's line as a revision lists it. */
function lineOf(params: {
  /** What the revision lists. @example `{ blob: "aaaa", … }` */
  listing: Listing;

  /** The record. @example "kb/a.md" */
  path: string;
}): DraftLine {
  const { listing, path } = params;

  return {
    blob: listing.blob,
    commit: listing.commit,
    ...(listing.isRenewal ? { isRenewal: true } : {}),
    ...(listing.leftBy === undefined
      ? {}
      : { left: { commentId: listing.leftBy, login: "ann" } }),
    path,
  };
}

/** Write a revision's text: each record's line, then the head's. */
function textOf(params: {
  /** Whether a record may be written twice. @example false */
  canRepeat: boolean;

  /** The revision. @example `{ at: "…", hasHead: true, listings: [] }` */
  model: RevisionModel;
}): string {
  const { canRepeat, model } = params;
  const lines: string[] = [];

  for (const [index, listing] of model.listings.entries()) {
    if (listing === undefined) {
      continue;
    }

    const line = lineOf({ listing, path: String(PATHS[index]) });
    const format = listing.isListed ? formatListedLine : formatDraftLine;

    lines.push(format(line));

    // The first of a record's two lines is the one that counts.
    if (canRepeat && listing.isTwice) {
      lines.push(format({ ...line, blob: "ffff" }));
    }
  }

  return bodyOf([...lines, ...(model.hasHead ? [formatHeadLine(HEAD)] : [])]);
}

describe("readAnchorLines over generated histories", () => {
  test("dates every record's line as its own run of revisions says", () => {
    fc.assert(
      fc.property(REVISIONS_ARB, fc.boolean(), (generated, isEdited) => {
        // Given - a comment whose newest text can be read, written from the
        // lists, and sometimes never edited, so dated from its post
        const [first = NOTHING_LISTED, ...older] = generated;
        const newest = { ...first, hasHead: true };
        const models = isEdited ? [newest, ...older] : [];
        const body = textOf({ canRepeat: false, model: newest });
        const comment: CommentHistory = {
          author: "github-actions",
          body,
          createdAt: CREATED_AT,
          revisions: models.map((model, index) => ({
            body: index === 0 ? body : textOf({ canRepeat: true, model }),
            editedAt: model.at,
            editor: "github-actions",
          })),
        };

        // When - reading its lines
        const read = readAnchorLines(comment);

        // Then - each record ready to sign off now, with the times its own
        // listings give
        const expected = newest.listings.flatMap((now, position) => {
          if (now === undefined || now.isListed) {
            return [];
          }

          const path = String(PATHS[position]);

          return [
            [
              path,
              {
                ...lineOf({ listing: now, path }),
                leftAt:
                  now.leftBy === undefined
                    ? undefined
                    : expectTime({
                        createdAt: CREATED_AT,
                        isSame: (then) =>
                          then.blob === now.blob && then.leftBy === now.leftBy,
                        models,
                        position,
                      }),
                shownAt: expectTime({
                  createdAt: CREATED_AT,
                  isSame: (then) =>
                    then.blob === now.blob &&
                    then.commit === now.commit &&
                    then.isRenewal === now.isRenewal,
                  models,
                  position,
                }),
              },
            ],
          ];
        });

        expect(read.isOk && [...read.value.anchors]).toStrictEqual(expected);
      }),
      RUN_OPTIONS
    );
  });
});
