/*
 * The facts `T001` gives about a draft signed off before, each on its own.
 *
 * - The sign-off comment lays them out, so it needn't read them back out of
 *   the finding's message.
 */

import { readDisplayName } from "./display-name-rule.ts";
import { readPath } from "./json.ts";

/** What a branch changed in a draft, as `T001` judges it. */
export type DraftChange = (typeof DRAFT_CHANGES)[number];

/** Why a draft that was signed off before needs signing off again. */
export type DraftFacts = {
  /**
   * What the branch changed, the first of these that fits, or nothing
   * without a base copy to tell by.
   *
   * - `text`: the record's text, whatever else changed.
   *
   * - `frontmatter`: its frontmatter, in a key that counts or one that can't
   *   be compared, with any cited file that changed too in the finding's
   *   `sources`; or in no key that counts, with no cited file changed.
   *
   * - `sources`: a file it cites.
   *
   * @example "sources"
   */
  change?: DraftChange;

  /**
   * When the record was last marked as changed: its `generated.at`.
   *
   * @example "2026-10-03T09:00:00Z"
   */
  changedAt: string;

  /**
   * Who marked it as changed, its `generated.by`, when it can be read.
   *
   * @example "claude-code/claude-opus-5-5"
   */
  changedBy?: string;

  /**
   * The frontmatter keys whose content the branch changed, as `T006` counts
   * them, sorted, whatever else it changed.
   *
   * - Empty when it changed none, such as a re-stamp's own keys alone, and
   *   missing when they can't be compared one by one, or there's no base copy
   *   to compare with.
   *
   * @example `["description"]`
   */
  changedKeys?: string[];

  /**
   * The reason a re-stamp recorded for the change, such as the merge
   * driver's, when it did.
   *
   * @example "src/check.ts changed"
   */
  reason?: string;

  /**
   * When the latest sign-off was made, which the change outdated.
   *
   * @example "2026-10-02T15:00:00Z"
   */
  signedOffAt: string;

  /** Who made the latest sign-off. @example "human:jjloneman" */
  signedOffBy: string;

  /**
   * The display name that sign-off holds beside `signedOffBy`, when it
   * holds one.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  signedOffByDisplayName?: string;
};

/** What a branch can have changed in a draft, as a finding names it. */
const DRAFT_CHANGES = ["frontmatter", "sources", "text"] as const;

/**
 * Read a finding's draft facts from parsed JSON, or nothing when they
 * aren't all there, so a drafts file can't slip in a field of another type.
 */
export function readDraftFacts(value: unknown): DraftFacts | undefined {
  const change = DRAFT_CHANGES.find(
    (known) => known === readPath({ keys: ["change"], value })
  );
  const changedAt = readPath({ keys: ["changedAt"], value });
  const changedBy = readPath({ keys: ["changedBy"], value });
  const changedKeys = readPath({ keys: ["changedKeys"], value });
  const reason = readPath({ keys: ["reason"], value });
  const signedOffAt = readPath({ keys: ["signedOffAt"], value });
  const signedOffBy = readPath({ keys: ["signedOffBy"], value });
  const signedOffByDisplayName = readDisplayName(
    readPath({ keys: ["signedOffByDisplayName"], value })
  );

  return typeof changedAt === "string" &&
    typeof signedOffAt === "string" &&
    typeof signedOffBy === "string"
    ? {
        ...(change === undefined ? {} : { change }),
        changedAt,
        ...(typeof changedBy === "string" ? { changedBy } : {}),
        ...(Array.isArray(changedKeys) &&
        changedKeys.every((key) => typeof key === "string")
          ? { changedKeys }
          : {}),
        ...(typeof reason === "string" && reason !== "" ? { reason } : {}),
        signedOffAt,
        signedOffBy,
        ...(signedOffByDisplayName === undefined
          ? {}
          : { signedOffByDisplayName }),
      }
    : undefined;
}
