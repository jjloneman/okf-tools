/*
 * How a timestamp reads and what may be written (OKF v0.3 §5): `readTime`, the
 * one reader every check, trust read and report shares, and
 * `isWritableTimestamp`, the shape `verifyRecord` and `touchRecord` write.
 *
 * - They import no other frontmatter module but the `Timestamp` type, so any
 *   module can read a time without a cycle.
 */

import { DateTime } from "luxon";

import type { Timestamp } from "./types.ts";

/** A four-digit year, month and day, such as `2026-11-11`. */
const TIMESTAMP_DATE = String.raw`\d{4}-\d{2}-\d{2}`;

/** An hour from 00 to 23, as luxon reads it. */
const TIMESTAMP_HOUR = String.raw`(?:[01]\d|2[0-3])`;

/** Minutes or seconds, from 00 to 59. */
const TIMESTAMP_MINUTE = String.raw`[0-5]\d`;

/**
 * The time of day, RFC 3339's `partial-time`: hours, minutes and seconds,
 * then an optional fraction after a period.
 */
const TIMESTAMP_TIME =
  String.raw`${TIMESTAMP_HOUR}:${TIMESTAMP_MINUTE}:${TIMESTAMP_MINUTE}` +
  String.raw`(?:\.\d+)?`;

/** A signed hours-and-minutes offset, RFC 3339's `time-numoffset`. */
const TIMESTAMP_NUMERIC_OFFSET =
  String.raw`[+-]${TIMESTAMP_HOUR}` + String.raw`:${TIMESTAMP_MINUTE}`;

/**
 * A timestamp in one of OKF v0.3's two forms (§5): RFC 3339's `date-time`,
 * with its offset, or its `full-date` alone.
 *
 * - RFC 3339 lets `T` and `Z` be lower case, so a reader takes them.
 *
 * - Hours, minutes and offsets are range-checked here, since luxon reads
 *   `24:00` and `+99:99`; luxon then checks the calendar, so a day the month
 *   lacks is refused.
 *
 * - A leap second, `:60`, is refused, since luxon can't hold one.
 */
const READABLE_TIMESTAMP = new RegExp(
  String.raw`^${TIMESTAMP_DATE}` +
    String.raw`(?:[Tt]${TIMESTAMP_TIME}(?:[Zz]|${TIMESTAMP_NUMERIC_OFFSET}))?$`,
  "u"
);

/**
 * The shape of a timestamp `verifyRecord` and `touchRecord` write: RFC 3339's
 * `date-time`, with seconds, an upper-case `T`, and `Z` or an offset.
 *
 * - A date alone can't say when on the day the sign-off was made.
 *
 * - A decimal comma would end the value inside `{ by, at }`, and §5 has no
 *   comma, so a fraction takes a period.
 */
const WRITABLE_TIMESTAMP = new RegExp(
  String.raw`^${TIMESTAMP_DATE}T${TIMESTAMP_TIME}` +
    String.raw`(?:Z|${TIMESTAMP_NUMERIC_OFFSET})$`,
  "u"
);

/**
 * Whether `verifyRecord` or `touchRecord` can write a timestamp: one in
 * `WRITABLE_TIMESTAMP`'s shape that `readTime` reads, so a day the month
 * lacks is refused too, and the sign-off can always be dated.
 */
export function isWritableTimestamp(value: string): boolean {
  return WRITABLE_TIMESTAMP.test(value) && readTime(value).isValid;
}

/**
 * Read a timestamp as OKF v0.3 does (§5), the one reader every check, trust
 * read and report shares, so none can disagree about a time.
 *
 * - Only `READABLE_TIMESTAMP`'s two forms are read; a date alone means the
 *   start of that day in UTC.
 *
 * - Anything else, such as a time with no offset or a space before it, reads
 *   as an invalid time, which no caller trusts (§13.2).
 */
export function readTime(value: Timestamp): DateTime {
  return READABLE_TIMESTAMP.test(value)
    ? DateTime.fromISO(value, { zone: "utc" })
    : DateTime.invalid("not an OKF v0.3 timestamp (§5)");
}
