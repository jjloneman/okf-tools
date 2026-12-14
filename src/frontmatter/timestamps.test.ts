import { describe, expect, test } from "vitest";

import { isValidTimestamp } from "../spec-readers.ts";
import { isWritableTimestamp, readTime } from "./timestamps.ts";

/**
 * Timestamps in every shape a record has held, each with whether §5 reads it
 * and whether `verifyRecord` may write it.
 */
const CORPUS = [
  {
    description: "a date-time in UTC",
    isReadable: true,
    isWritable: true,
    value: "2026-06-30T14:00:00Z",
  },
  {
    description: "a date alone",
    isReadable: true,
    isWritable: false,
    value: "2026-06-30",
  },
  {
    description: "a fraction of a second",
    isReadable: true,
    isWritable: true,
    value: "2026-06-30T14:00:00.123Z",
  },
  {
    description: "a long fraction",
    isReadable: true,
    isWritable: true,
    value: "2026-06-30T14:00:00.123456789012345678901234567890Z",
  },
  {
    description: "an offset",
    isReadable: true,
    isWritable: true,
    value: "2026-06-30T14:00:00+02:00",
  },
  {
    description: "the largest offset",
    isReadable: true,
    isWritable: true,
    value: "2026-06-30T14:00:00+23:59",
  },
  {
    description: "an unknown local offset",
    isReadable: true,
    isWritable: true,
    value: "2026-06-30T14:00:00-00:00",
  },
  {
    description: "a lower-case t and z",
    isReadable: true,
    isWritable: false,
    value: "2026-06-30t14:00:00z",
  },
  {
    description: "the first year",
    isReadable: true,
    isWritable: false,
    value: "0000-01-01",
  },
  {
    description: "the last day",
    isReadable: true,
    isWritable: false,
    value: "9999-12-31",
  },
  {
    description: "no seconds",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14:00Z",
  },
  {
    description: "an offset, without seconds",
    isReadable: false,
    isWritable: false,
    value: "2026-10-02T15:30+02:00",
  },
  {
    description: "no offset",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14:00:00",
  },
  {
    description: "a space before the time",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30 14:00:00",
  },
  {
    description: "a space before the time, with a zone",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30 14:00:00Z",
  },
  {
    description: "an hour alone",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14Z",
  },
  {
    description: "a leap second",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14:00:60Z",
  },
  {
    description: "hour 24",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T24:00:00Z",
  },
  {
    description: "an offset with no colon",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14:00:00+0200",
  },
  {
    description: "an offset out of range",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14:00:00+99:99",
  },
  {
    description: "a decimal comma",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14:00:00,5Z",
  },
  {
    description: "a point with no digits",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30T14:00:00.Z",
  },
  {
    description: "a trailing space",
    isReadable: false,
    isWritable: false,
    value: "2026-06-30 ",
  },
  {
    description: "a month that doesn't exist",
    isReadable: false,
    isWritable: false,
    value: "2026-13-45",
  },
  {
    description: "a day the month lacks",
    isReadable: false,
    isWritable: false,
    value: "2026-02-30",
  },
  {
    description: "an ISO week",
    isReadable: false,
    isWritable: false,
    value: "2026-W27",
  },
  {
    description: "an ordinal date",
    isReadable: false,
    isWritable: false,
    value: "2026-181",
  },
  {
    description: "ISO 8601's basic form",
    isReadable: false,
    isWritable: false,
    value: "20260630",
  },
  {
    description: "a month alone",
    isReadable: false,
    isWritable: false,
    value: "2026-06",
  },
  {
    description: "a year alone",
    isReadable: false,
    isWritable: false,
    value: "2026",
  },
  {
    description: "a six-digit year",
    isReadable: false,
    isWritable: false,
    value: "+012026-06-30T14:00:00Z",
  },
  {
    description: "prose",
    isReadable: false,
    isWritable: false,
    value: "next tuesday",
  },
];

describe("readTime", () => {
  test.each(CORPUS)(
    "reads $description: $isReadable",
    ({ isReadable, value }) => {
      // When/Then - only §5's two forms read as a time
      expect(readTime(value).isValid).toBe(isReadable);
    }
  );

  test("reads a date alone as the start of that day in UTC", () => {
    // When - reading a date alone
    const time = readTime("2026-06-30");

    // Then - midnight UTC (§5)
    expect(time.toUTC().toISO()).toBe("2026-06-30T00:00:00.000Z");
  });

  test("reads an offset as the instant it names", () => {
    // When - reading a time two hours ahead of UTC
    const time = readTime("2026-06-30T14:00:00+02:00");

    // Then - the same instant in UTC
    expect(time.toUTC().toISO()).toBe("2026-06-30T12:00:00.000Z");
  });

  test.each(CORPUS)("agrees with W101's check on $description", ({ value }) => {
    // When/Then - the trust reads and W101 never disagree about a time
    expect(isValidTimestamp(value)).toBe(readTime(value).isValid);
  });
});

describe("isWritableTimestamp", () => {
  test.each(CORPUS)(
    "writes $description: $isWritable",
    ({ isWritable, value }) => {
      // When/Then - only a date-time with seconds and an upper-case T and Z
      expect(isWritableTimestamp(value)).toBe(isWritable);
    }
  );
});
