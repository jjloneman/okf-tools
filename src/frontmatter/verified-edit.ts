/*
 * Plans the edits that add or renew the signer's `verified` event, keeping
 * every earlier event as the history OKF v0.3 keeps (§5.3).
 *
 * - The signer's latest event is renewed when nothing changed since it, and
 *   a new event is appended when `generated.at` is later, so a record gains
 *   one line per change, not per sign-off.
 *
 * - The choice reads only the text and the new `at`, never the clock, so a
 *   sign-off redone later, as `uncommitted-sign-offs.ts` redoes one, makes
 *   the same choice.
 *
 * - A new event is one line, `{ by: "…", at: "…" }`, both values
 *   double-quoted, so every YAML reader reads it back as written.
 */

import { isMap, stringify } from "yaml";

import type { EditableLayout, Entry } from "./layout-types.ts";

import { readEntries } from "./layout.ts";
import { createEntry, toQuoted } from "./meaning.ts";
import { findLineEnd, readIndent, readLineBreak } from "./position.ts";
import {
  ENTRY_KEYS,
  findLatestIndex,
  findPair,
  type Frontmatter,
  FRONTMATTER_KEYS,
  isSignersBy,
  readNodeEnd,
  type TextParams,
  toSeconds,
} from "./shared.ts";
import { type TextEdit, writeScalar } from "./text-edit.ts";
import { readTime } from "./timestamps.ts";
import { readTrustTimes } from "./trust-times.ts";
import {
  ENTRY_STYLES,
  type EntryStyle,
  type Timestamp,
  type VerifyRecordParams,
} from "./types.ts";
import { readTimestamp } from "./values.ts";
import { planAppend } from "./verified-append.ts";

/**
 * How an `at` with milliseconds is written: RFC 3339 in UTC, as luxon's
 * format tokens spell it.
 */
const MILLISECOND_TIMESTAMP = "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'";

/**
 * A time's fraction of a second past its milliseconds, such as `456` in
 * `…42.123456Z`, which luxon drops when it reads the time; §5 has no comma
 * for the point, so `readTime` refuses one.
 */
const SUB_MILLISECOND = /\.\d{3}(?<rest>\d+)/u;

/** What `planVerifiedEdit` needs: the parse, its layout, who, when, how. */
export type PlanVerifiedEditParams = {
  /**
   * The frontmatter, parsed, for its `generated.at`.
   *
   * @example `parseFrontmatter("generated: { by: a/1, at: … }")`
   */
  doc: Frontmatter;

  /**
   * The frontmatter's `status` and `verified`, checked editable.
   *
   * @example `readEditableLayout({ doc, text }).layout`
   */
  layout: EditableLayout;

  /**
   * The opening fence's line break, for a line added to empty frontmatter.
   *
   * @example `"\n"`
   */
  lineBreak: string;

  /**
   * Where a first event goes, as `okf.style` asks.
   *
   * @example "match"
   */
  style: EntryStyle;
} & Pick<VerifyRecordParams, "at" | "verifiedBy"> &
  TextParams;

/** The planned edits, with what the meaning check needs to check them. */
export type VerifiedEditPlan = {
  /**
   * The `at` written, which may carry milliseconds the caller's didn't.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: Timestamp;

  /**
   * The edits to make, none overlapping another.
   *
   * @example `[{ end: 40, start: 40, text: "\n  - { … }" }]`
   */
  edits: TextEdit[];

  /**
   * Whether the `at` written is at or after `generated.at`, to the
   * millisecond, or `generated.at` can't be read, so the event is current
   * (§5.3).
   *
   * @example true
   */
  isCurrent: boolean;

  /**
   * Whether a first event goes in a `-` list rather than bare.
   *
   * @example false
   */
  isList: boolean;

  /**
   * Whether a new event is appended, rather than the signer's latest renewed.
   *
   * @example true
   */
  shouldAppend: boolean;
};

/** What `renewOwnEntry` and `addTimestamp` need: the event and its `at`. */
type RenewParams = {
  /**
   * The timestamp to write.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: Timestamp;

  /**
   * The signer's event.
   *
   * @example `readEntries(layout.verified)[0]`
   */
  entry: Entry;
} & TextParams;

/**
 * Plan the edits that add or renew the signer's `verified` event.
 *
 * - The signer's latest event, by its latest readable `at` as `findOwnEntry`
 *   picks it, is renewed when it has no readable `at`, when `generated.at`
 *   can't be read, or when it's at or after `generated.at`, to the
 *   millisecond; otherwise a new event is appended after the others.
 *
 * - `isCurrent` says whether the new `at` is current, for `verifyRecord` to
 *   refuse one that never would be.
 *
 * - A first event goes bare, `verified: { … }`, or in a `-` list, as
 *   `okf.style` says (see `isListAsked`); a bare mapping, flow or block,
 *   becomes a list when an event is added.
 *
 * - The `at` is written with milliseconds when, as given, it falls in the
 *   same second as a later `generated.at`, such as another producer's
 *   `…42.900Z`, so a sign-off made now is always current.
 */
export function planVerifiedEdit(
  params: PlanVerifiedEditParams
): VerifiedEditPlan {
  const { doc, layout, style, text, verifiedBy } = params;
  const { generatedAt } = readTrustTimes(doc);
  const at = readSignOffTime({ at: params.at, generatedAt });
  const isList = isListAsked({ layout, style });
  const ownEntries = readEntries(layout.verified).filter(
    ({ by }) => by !== undefined && isSignersBy({ by, verifiedBy })
  );
  const ownEntry =
    ownEntries[findLatestIndex(ownEntries.map(({ at }) => readTimestamp(at)))];
  const generatedTime =
    generatedAt === undefined ? undefined : readTime(generatedAt);
  const isCurrent =
    generatedTime?.isValid !== true ||
    generatedTime.toMillis() <= readTime(at).toMillis();

  if (ownEntry !== undefined && isRenewal({ entry: ownEntry, generatedAt })) {
    return {
      at,
      edits: [renewOwnEntry({ at, entry: ownEntry, text })],
      isCurrent,
      isList,
      shouldAppend: false,
    };
  }

  const event = stringify(createEntry({ at, verifiedBy }), {
    lineWidth: 0,
  }).trimEnd();
  return {
    at,
    edits: planAppend({ ...params, event, isList }),
    isCurrent,
    isList,
    shouldAppend: true,
  };
}

/** Plan the edit that adds an `at` to the signer's event, which has none. */
function addTimestamp(params: RenewParams): TextEdit {
  const { at, entry, text } = params;
  const { node } = entry;
  const field = `${ENTRY_KEYS.at}: ${writeQuoted(at)}`;

  if (node.flow === true) {
    const insertAt = Math.max(
      ...node.items.flatMap(({ key, value }) => [
        readNodeEnd(key),
        readNodeEnd(value),
      ])
    );

    return { end: insertAt, start: insertAt, text: `, ${field}` };
  }

  const insertAt = findLineEnd({ index: readNodeEnd(node), text });
  const lineBreak = readLineBreak({ index: insertAt, text });
  const indent = readIndent({ index: node.range[0], text });

  return {
    end: insertAt,
    start: insertAt,
    text: `${lineBreak}${indent}${field}`,
  };
}

/**
 * Whether a first event goes in a `-` list: `block` asks for one, and
 * `match` does when `generated` is written as a block mapping; `inline`
 * writes it bare.
 */
function isListAsked(params: {
  /**
   * The frontmatter's `status` and `verified`, checked editable.
   *
   * @example `readEditableLayout({ doc, text }).layout`
   */
  layout: EditableLayout;

  /** The style asked for. @example "match" */
  style: EntryStyle;
}): boolean {
  const { layout, style } = params;
  const { map } = layout;
  const generated =
    map === undefined
      ? undefined
      : findPair({ key: FRONTMATTER_KEYS.generated, map })?.value;

  return (
    style === ENTRY_STYLES.block ||
    (style === ENTRY_STYLES.match &&
      isMap(generated) &&
      generated.flow !== true)
  );
}

/**
 * Whether the signer's latest event is renewed rather than kept as history:
 * it can't be dated, `generated.at` can't be read, or nothing changed since
 * it, to the millisecond.
 */
function isRenewal(params: {
  /** The signer's latest event. @example `readEntries(verified)[0]` */
  entry: Entry;

  /**
   * The record's `generated.at`, if it says.
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: Timestamp | undefined;
}): boolean {
  const { entry, generatedAt } = params;
  const ownAt = readTimestamp(entry.at);
  const ownTime = ownAt === undefined ? undefined : readTime(ownAt);
  const generatedTime =
    generatedAt === undefined ? undefined : readTime(generatedAt);

  return (
    ownTime?.isValid !== true ||
    generatedTime?.isValid !== true ||
    ownTime.toMillis() >= generatedTime.toMillis()
  );
}

/**
 * Read the `at` to write: as given, or with milliseconds when, as given, it
 * falls in the same second as a later `generated.at`, which it then takes,
 * so the sign-off is current.
 *
 * - A `generated.at` written past the millisecond, such as `…42.123456Z`, is
 *   taken up to the next millisecond, `…42.124Z`, so a reader that compares
 *   every digit still finds the sign-off at or after it.
 */
function readSignOffTime(params: {
  /** The `at` asked for. @example "2026-12-12T19:57:42Z" */
  at: Timestamp;

  /**
   * The record's `generated.at`, if it says.
   *
   * @example "2026-12-12T19:57:42.900Z"
   */
  generatedAt: Timestamp | undefined;
}): Timestamp {
  const { at, generatedAt } = params;
  const time = readTime(at);
  const readGenerated =
    generatedAt === undefined ? undefined : readTime(generatedAt);
  const hasSubMillisecond = /[1-9]/u.test(
    SUB_MILLISECOND.exec(generatedAt ?? "")?.groups?.rest ?? ""
  );

  // The second is judged before rounding, so `…42.999999Z` still takes an
  // `at` of `…42Z`, written as `…43.000Z`.
  if (
    readGenerated?.isValid !== true ||
    toSeconds(readGenerated) !== toSeconds(time)
  ) {
    return at;
  }

  const generatedTime = hasSubMillisecond
    ? readGenerated.plus({ milliseconds: 1 })
    : readGenerated;

  if (generatedTime.toMillis() <= time.toMillis()) {
    return at;
  }

  return generatedTime.toUTC().toFormat(MILLISECOND_TIMESTAMP);
}

/** Plan the edit that renews the signer's `at`, or adds one it lacks. */
function renewOwnEntry(params: RenewParams): TextEdit {
  const { at, entry, text } = params;

  return entry.at === undefined
    ? addTimestamp(params)
    : writeScalar({ isQuoted: true, node: entry.at, text, value: at });
}

/** Write a value double-quoted, as a new `by` or `at` is written. */
function writeQuoted(value: string): string {
  return stringify(toQuoted(value), { lineWidth: 0 }).trimEnd();
}
