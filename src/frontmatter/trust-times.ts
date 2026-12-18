/*
 * Reads what a record's trust tier is judged by, `generated.at` and every
 * `verified` event, as OKF v0.3 counts them (§5.2, §11.2), for
 * `readRecordSummary` and `revoke.ts`.
 */

import { isSeq } from "yaml";

import type { Timestamp, Verification } from "./types.ts";

import { DISPLAY_NAME_KEY, readDisplayName } from "../display-name-rule.ts";
import {
  ENTRY_KEYS,
  type Frontmatter,
  FRONTMATTER_KEYS,
  readField,
} from "./shared.ts";
import { isBlank, readTimestamp } from "./values.ts";

/**
 * Read what a record's trust tier is judged by, `generated.at` and every
 * `verified` event, from its parsed frontmatter, as `readRecordSummary`
 * reads them.
 */
export function readTrustTimes(doc: Frontmatter): {
  /**
   * When the record was last generated, if it says.
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: Timestamp | undefined;

  /**
   * Every `verified` event with both a `by` and an `at`.
   *
   * @example `[{ at: "2026-10-02T13:30:00Z", by: "human:jjloneman" }]`
   */
  verifications: Verification[];
} {
  const generated = readField({
    doc,
    key: FRONTMATTER_KEYS.generated,
    map: doc.contents,
  });

  // A `generated` with no `by` is ignored (§5.2, §11.2), as `okf check`'s
  // `readGeneratedAt` ignores it.
  const hasBy = !isBlank(
    readField({ doc, key: ENTRY_KEYS.by, map: generated })
  );

  return {
    generatedAt: hasBy
      ? readTimestamp(readField({ doc, key: ENTRY_KEYS.at, map: generated }))
      : undefined,
    verifications: readVerifications(doc),
  };
}

/**
 * Read every `verified` event that has both a `by` and an `at`, aliases
 * resolved by `readField`; a bare mapping is one event, as OKF reads it.
 */
function readVerifications(doc: Frontmatter): Verification[] {
  const verified = readField({
    doc,
    key: FRONTMATTER_KEYS.verified,
    map: doc.contents,
  });
  const entries: unknown[] = isSeq(verified) ? verified.items : [verified];

  return entries.flatMap((map) => {
    // `readTimestamp` reads any single non-null, non-empty value, a `by`
    // and a display name too.
    const by = readTimestamp(readField({ doc, key: ENTRY_KEYS.by, map }));
    const at = readTimestamp(readField({ doc, key: ENTRY_KEYS.at, map }));
    const displayName = readDisplayName(
      readTimestamp(readField({ doc, key: DISPLAY_NAME_KEY, map }))
    );

    if (by === undefined || at === undefined) {
      return [];
    }

    return displayName === undefined ? [{ at, by }] : [{ at, by, displayName }];
  });
}
