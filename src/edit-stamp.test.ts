import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";

import { toEditTimestamp } from "./edit-stamp.ts";

/** The time of each edit, partway through a second. */
const NOW = DateTime.utc().set({
  day: 15,
  hour: 21,
  millisecond: 412,
  minute: 31,
  month: 12,
  second: 33,
  year: 2026,
});

/** The clock's whole second, which an edit writes when no event shares it. */
const WHOLE_SECOND = "2026-12-15T21:31:33Z";

/** The clock's time in milliseconds, later than a whole-second event. */
const CLOCK_TIME = "2026-12-15T21:31:33.412Z";

describe("toEditTimestamp", () => {
  test.each([
    { ats: [], description: "no event", expected: WHOLE_SECOND },
    {
      ats: ["2026-12-15T21:31:32.999Z"],
      description: "an event in an earlier second",
      expected: WHOLE_SECOND,
    },
    {
      ats: ["2026-12-15T21:31:34Z"],
      description: "an event ahead of the clock",
      expected: WHOLE_SECOND,
    },
    {
      ats: ["2026-12-15"],
      description: "a date alone",
      expected: WHOLE_SECOND,
    },
    {
      ats: ["2026-12-15 21:31:33"],
      description: "a time that can't be read",
      expected: WHOLE_SECOND,
    },
    {
      ats: ["2026-12-15T21:31:33Z"],
      description: "an event in the same second",
      expected: CLOCK_TIME,
    },
    {
      ats: ["2026-12-15T16:31:33-05:00"],
      description: "the same second in another zone",
      expected: CLOCK_TIME,
    },
    {
      ats: ["2026-12-15t21:31:33z"],
      description: "the same second in lower case",
      expected: CLOCK_TIME,
    },
    {
      ats: ["2026-12-15T21:31:33.412Z"],
      description: "an event in the same millisecond",
      expected: "2026-12-15T21:31:33.413Z",
    },
    {
      ats: ["2026-12-15T21:31:33.4129Z"],
      description: "an event past the millisecond",
      expected: "2026-12-15T21:31:33.413Z",
    },
    {
      ats: ["2026-12-15T21:31:33.700Z", "2026-12-15T21:31:33Z"],
      description: "the latest of two events in the second",
      expected: "2026-12-15T21:31:33.701Z",
    },
    {
      ats: ["2026-12-15T21:31:33.999Z"],
      description: "an event in the second's last millisecond",
      expected: "2026-12-15T21:31:34.000Z",
    },
    {
      ats: ["2026-12-15T21:31:33Z", "2026-12-15T21:40:00Z"],
      description: "an event in the second, beside one ahead of the clock",
      expected: CLOCK_TIME,
    },
  ])("gives $expected for $description", ({ ats, expected }) => {
    // Given - the record's events, by any actor
    const verifications = ats.map((at) => ({ at, by: "process:nightly" }));

    // When/Then - the time the edit writes
    expect(toEditTimestamp({ now: NOW, verifications })).toBe(expected);
  });
});
