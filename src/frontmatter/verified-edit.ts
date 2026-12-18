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
 * - A new event is `by`, then `at`, then any display name, every value
 *   double-quoted, so every YAML reader reads it back as written; it's one
 *   line, `{ by: "…", at: "…" }`, or a block mapping, as `okf.style` and
 *   `event-layout.ts` decide. A renewed one takes the display name too, as
 *   `display-name-edit.ts` writes it.
 */

import type { Outcome } from "../outcome.ts";
import type { EditableLayout, Entry } from "./layout-types.ts";
import type { EntryStyle, Timestamp, VerifyRecordParams } from "./types.ts";

import { normalizeActor } from "../actor.ts";
import { DISPLAY_NAME_KEY } from "../display-name-rule.ts";
import { addFields, planDisplayNameEdit } from "./display-name-edit.ts";
import { type NewEvent, readEventLayout } from "./event-layout.ts";
import { readEntries } from "./layout.ts";
import { writeQuoted } from "./meaning.ts";
import {
  ENTRY_KEYS,
  findLatestIndex,
  findPair,
  type Frontmatter,
  FRONTMATTER_KEYS,
  isSignersBy,
  type TextParams,
  toSeconds,
} from "./shared.ts";
import { type TextEdit, writeScalar } from "./text-edit.ts";
import { readTime } from "./timestamps.ts";
import { readTrustTimes } from "./trust-times.ts";
import { readTimestamp } from "./values.ts";
import { isFirstEventListed, planAppend } from "./verified-append.ts";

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
   * How a new event is laid out, as `okf.style` asks.
   *
   * @example "match"
   */
  style: EntryStyle;
} & Pick<VerifyRecordParams, "at" | "displayName" | "verifiedBy"> &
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
   * Why the signer's renewed event can't take the display name, if it
   * can't, as `planDisplayNameEdit` says.
   *
   * @example "the signer's x-okf-display-name isn't a one-line value…"
   */
  problem?: string;

  /**
   * Whether a new event is appended, rather than the signer's latest renewed.
   *
   * @example true
   */
  shouldAppend: boolean;
};

/** What `renewOwnEntry` needs: the event, its `at` and its display name. */
type RenewParams = {
  /**
   * The timestamp to write.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: Timestamp;

  /**
   * The display name to write, or `undefined` for none.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName: string | undefined;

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
 * - The event's layout comes from `okf.style` and the record, as
 *   `readEventLayout` reads it; a first event goes in a `-` list when it's a
 *   block mapping, and bare, `verified: { … }`, otherwise (see
 *   `isFirstEventListed`); a bare mapping, flow or block, becomes a list
 *   when an event is added.
 *
 * - The `at` is written with milliseconds when, as given, it falls in the
 *   same second as a later `generated.at`, such as another producer's
 *   `…42.900Z`, so a sign-off made now is always current.
 */
export function planVerifiedEdit(
  params: PlanVerifiedEditParams
): VerifiedEditPlan {
  const { displayName, doc, layout, style, text, verifiedBy } = params;
  const { generatedAt } = readTrustTimes(doc);
  const at = readSignOffTime({ at: params.at, generatedAt });
  const entries = readEntries(layout.verified);
  const event: NewEvent = {
    fields: [
      [ENTRY_KEYS.by, writeQuoted(normalizeActor(verifiedBy))],
      [ENTRY_KEYS.at, writeQuoted(at)],
      ...(displayName === undefined
        ? []
        : [
            [DISPLAY_NAME_KEY, writeQuoted(displayName)] satisfies [
              string,
              string,
            ],
          ]),
    ],
    layout: readEventLayout({
      events: entries.map(({ node }) => node),
      generated:
        layout.map === undefined
          ? undefined
          : findPair({ key: FRONTMATTER_KEYS.generated, map: layout.map })
              ?.value,
      style,
    }),
  };
  const isList = isFirstEventListed({ event, layout, text });
  const ownEntries = entries.filter(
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
    const renewal = renewOwnEntry({ at, displayName, entry: ownEntry, text });

    return {
      at,
      edits: renewal.isOk ? renewal.value : [],
      isCurrent,
      isList,
      ...(renewal.isOk ? {} : { problem: renewal.reason }),
      shouldAppend: false,
    };
  }

  return {
    at,
    edits: planAppend({ ...params, event, isList }),
    isCurrent,
    isList,
    shouldAppend: true,
  };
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

/**
 * Plan the edits that renew the signer's event: its `at` rewritten, or
 * added when it has none, and its display name brought in line with the
 * one given, as `planDisplayNameEdit` plans it.
 *
 * - Fields the event lacks are added in one edit, `at` first, so two
 *   insertions never land at one place.
 *
 * @returns the edits, or why the display name can't be changed.
 */
function renewOwnEntry(params: RenewParams): Outcome<TextEdit[]> {
  const { at, displayName, entry, text } = params;
  const name = planDisplayNameEdit({ displayName, entry, text });

  if (!name.isOk) {
    return name;
  }

  const fields = [
    ...(entry.at === undefined ? [`${ENTRY_KEYS.at}: ${writeQuoted(at)}`] : []),
    ...(name.field === undefined ? [] : [name.field]),
  ];
  const edits = [
    ...(entry.at === undefined
      ? []
      : [writeScalar({ isQuoted: true, node: entry.at, text, value: at })]),
    ...(name.edit === undefined ? [] : [name.edit]),
    ...(fields.length === 0 ? [] : [addFields({ entry, fields, text })]),
  ];

  return { isOk: true, value: edits };
}
