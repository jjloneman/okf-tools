/*
 * Puts both sides' sign-off stamps back in a merged record for the merge
 * driver, and has a sign-off the merge keeps bring its own side's `status`.
 *
 * - A sign-off sets a `draft` status `stable` and takes out a re-stamp's
 *   reason, so those two fields belong with it. Taking them from the current
 *   side instead left a record the other side signed off as a draft, which
 *   `okf check`'s `T002` flags.
 *
 * - Only a sign-off `T002` counts brings them: one still in the merged record,
 *   at or after `generated.at` (OKF v0.3 §5.3), and not ahead of the clock,
 *   which `isStandingSignOff` reads.
 *
 * - Nothing here touches the file system or git.
 */

import type { Outcome } from "../outcome.ts";

import { mergeVerified } from "./merge-verified.ts";
import { restoreStamps, type Stamps } from "./merge.ts";
import {
  isStandingSignOff,
  readRecordSummary,
  type RecordSummary,
} from "./read.ts";
import { FRONTMATTER_KEYS } from "./shared.ts";
import { RECORD_STATUSES } from "./types.ts";
import { identifyEvent } from "./verified-events.ts";

/** The fields a sign-off writes beside its `verified` event. */
const SIGN_OFF_KEYS = [
  FRONTMATTER_KEYS.restampReason,
  FRONTMATTER_KEYS.status,
] as const;

/** An actor no record names, since every side's sign-offs are read alike. */
export const ANY_SIGNER = "okf:merge-driver";

/** What `putBackStamps` needs: the three versions and the masked merge. */
export type PutBackStampsParams = {
  /**
   * The common ancestor, its text empty for a file both sides added.
   *
   * @example `{ stamps: new Map(), text: "" }`
   */
  base: StampedSide;

  /**
   * Whether both sides hold the merged text and mean the same `generated`,
   * so a sign-off on either side covers it.
   *
   * @example true
   */
  isCovered: boolean;

  /** The current side. @example `{ stamps, text: "---\n…" }` */
  ours: StampedSide;

  /**
   * The merged record, holding placeholder lines.
   *
   * @example `'---\ntitle: T\n# okf-merge-1 after "title"\n---\n'`
   */
  text: string;

  /** The other side. @example `{ stamps, text: "---\n…" }` */
  theirs: StampedSide;

  /** The token the placeholders hold. @example "okf-merge-3f2a" */
  token: string;
};

/** One version of the record, and the stamps masked in it. */
export type StampedSide = {
  /**
   * Its masked stamps.
   *
   * @example
   * ```ts
   * new Map([["status", { anchor: "title", text: "status: stable" }]])
   * ```
   */
  stamps: Stamps;

  /** Its text as git passed it. @example `"---\ntype: Decision\n…"` */
  text: string;
};

/**
 * Put both sides' stamps back in a merged record, the current side's first,
 * and merge its `verified` events three ways.
 *
 * - When a sign-off covers the merged text, `status` and
 *   `x-okf-restamp-reason` come from the side it was made on, as
 *   `findSignedSide` finds it, a field that side lacks left out.
 *
 * @returns the record, or why its stamps can't be put back.
 */
export function putBackStamps(params: PutBackStampsParams): Outcome<string> {
  const { isCovered, ours, theirs } = params;
  const merged = restoreSides(params);

  if (!merged.isOk || !isCovered) {
    return merged;
  }

  const signed = findSignedSide({
    merged: merged.value,
    ours,
    theirs,
  });

  return signed === undefined
    ? merged
    : restoreSides({
        ...params,
        ours: takeSignOffFields({ side: ours, signed }),
        theirs: takeSignOffFields({ side: theirs, signed }),
      });
}

/**
 * Find the side whose `status` goes with a sign-off the merged record keeps:
 * the first, the current side before the other, that isn't a `draft` and
 * holds an event that's still in the merged record and stands there.
 *
 * - Events are read as `okf check` reads them, in any layout, since a
 *   `verified` every version writes the same is merged whatever it holds.
 *
 * @returns the side, or `undefined` when no such sign-off is left, such as
 * when it's older than `generated.at` or the other side revoked it.
 */
function findSignedSide(params: {
  /** The merged record. @example `"---\ntype: Decision\n…"` */
  merged: string;

  /** The current side. @example `{ stamps, text: "---\n…" }` */
  ours: StampedSide;

  /** The other side. @example `{ stamps, text: "---\n…" }` */
  theirs: StampedSide;
}): StampedSide | undefined {
  const { merged, ours, theirs } = params;
  const summary = summarize(merged);
  const standing = new Set(
    summary?.verifications
      ?.filter(({ at }) =>
        isStandingSignOff({ at, generatedAt: summary.generatedAt })
      )
      .map(identifyEvent)
  );

  return [ours, theirs].find(({ text }) => {
    const side = summarize(text);

    return (
      side?.status !== RECORD_STATUSES.draft &&
      side?.verifications?.some((event) =>
        standing.has(identifyEvent(event))
      ) === true
    );
  });
}

/** Put the sides' stamps back as given, then merge the `verified` events. */
function restoreSides(params: PutBackStampsParams): Outcome<string> {
  const { base, ours, text, theirs, token } = params;
  const restored = restoreStamps({
    base: base.stamps,
    ours: ours.stamps,
    text,
    theirs: theirs.stamps,
    token,
  });

  if (restored === undefined) {
    return {
      isOk: false,
      reason: "the merge kept no place for its sign-off stamps",
    };
  }

  const merged = mergeVerified({
    base: base.text,
    ours: ours.text,
    text: restored,
    theirs: theirs.text,
  });

  return merged.isOk
    ? merged
    : {
        isOk: false,
        reason: `its \`verified\` events can't be merged one by one, since ${merged.reason}`,
      };
}

/** Read a version's summary, whoever signed it off. */
function summarize(text: string): RecordSummary | undefined {
  return readRecordSummary({ text, verifiedBy: ANY_SIGNER });
}

/**
 * Give a side the signed-off side's `status` and re-stamp reason, each where
 * the side wrote its own, or none where the signed-off side has none.
 */
function takeSignOffFields(params: {
  /** The side to change. @example `{ stamps, text: "---\n…" }` */
  side: StampedSide;

  /** The signed-off side. @example `{ stamps, text: "---\n…" }` */
  signed: StampedSide;
}): StampedSide {
  const { side, signed } = params;
  const stamps = new Map(side.stamps);

  for (const key of SIGN_OFF_KEYS) {
    const stamp = signed.stamps.get(key);

    if (stamp === undefined) {
      stamps.delete(key);
    } else {
      stamps.set(key, {
        anchor: side.stamps.get(key)?.anchor ?? stamp.anchor,
        text: stamp.text,
      });
    }
  }

  return { ...side, stamps };
}
