/*
 * The time `okf touch` and `okf deprecate` write as `generated.at`: the
 * clock's, and later than any sign-off already made, so a sign-off from
 * before the edit never reads as covering it (OKF v0.3 §5.3).
 */

import type { DateTime } from "luxon";

import type { Timestamp, Verification } from "./frontmatter/types.ts";

import { readTime } from "./frontmatter/timestamps.ts";

/**
 * Word the time of an edit as its record writes it: the clock's whole
 * second, or, when a `verified` event falls in that second, a time in
 * milliseconds later than the event.
 *
 * - That time is the clock's, or 1 millisecond past the latest such event
 *   when that's later, so only an event in the second's last millisecond
 *   takes it into the next second.
 *
 * - A sign-off made in the same second after the edit is current at once,
 *   since `verifyRecord` then writes `generated.at`'s milliseconds too.
 *
 * - An event in a later second is ahead of the clock, as `T004` warns, and
 *   never moves the time, which would put the edit ahead of the clock too.
 */
export function toEditTimestamp(params: {
  /** The time of the edit, in UTC. @example DateTime.utc() */
  now: DateTime<true>;

  /**
   * The record's `verified` events, by any actor, history included.
   *
   * @example `[{ at: "2026-12-15T21:31:33Z", by: "human:jjloneman" }]`
   */
  verifications: readonly Verification[];
}): Timestamp {
  const { now, verifications } = params;
  const second = now.startOf("second");
  const nextSecond = second.plus({ seconds: 1 });

  // A time that can't be read compares as neither, so it's left out.
  const shared = verifications
    .map(({ at }) => readTime(at))
    .filter((time) => time >= second && time < nextSecond)
    .map((time) => time.diff(second).toMillis());

  if (shared.length === 0) {
    return second.toISO({ suppressMilliseconds: true });
  }

  const milliseconds = Math.max(now.millisecond, ...shared.map((ms) => ms + 1));

  return second.plus({ milliseconds }).toISO();
}
