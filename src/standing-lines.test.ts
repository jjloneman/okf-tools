import { describe, expect, test } from "vitest";

import {
  formatStandingLines,
  readStanding,
  type Standing,
} from "./standing-lines.ts";

/** What waits, with a path that could end a hidden comment. */
const STANDING: Standing = {
  commit: "9".repeat(40),
  number: 512,
  signOffs: [
    {
      at: "2026-12-16T20:00:00Z",
      blob: "3b18e512",
      issue: 481,
      login: "jj",
      path: "docs/a b -->.md",
    },
  ],
};

/** Its lines, as text. */
const TEXT: string = formatStandingLines(STANDING).join("\n");

describe("readStanding", () => {
  test.each([{ ending: "\n" }, { ending: "\r\n" }])(
    "reads back what was written, with $ending line breaks",
    ({ ending }) => {
      // When/Then - the same sign-offs
      expect(readStanding(TEXT.replaceAll("\n", ending))).toStrictEqual(
        STANDING
      );
    }
  );

  test("reads nothing when nothing waits", () => {
    // When/Then - no lines, and nothing from none
    expect(formatStandingLines(undefined)).toStrictEqual([]);
    expect(readStanding("none")).toBeUndefined();
    expect(readStanding(undefined)).toBeUndefined();
  });

  test("takes the first commit a text names", () => {
    // When - a second line names another
    const standing = readStanding(
      `${TEXT}\n<!-- okf-standing: ${"8".repeat(40)} 9 -->`
    );

    // Then - the first stays
    expect(standing?.number).toBe(512);
  });

  test.each([
    { description: "no commit", text: TEXT.split("\n").slice(1).join("\n") },
    { description: "no record", text: TEXT.split("\n").slice(0, 1).join("") },
    {
      description: "a path that isn't percent-encoding",
      text: TEXT.replace("docs%2Fa", "%E0%A4%A"),
    },
    { description: "a time with no zone", text: TEXT.replace("00Z ", "00 ") },
    { description: "lines inside others", text: TEXT.replaceAll("<!", "> <!") },
  ])("reads nothing from $description", ({ text }) => {
    // When/Then - nothing waits
    expect(readStanding(text)).toBeUndefined();
  });
});
