import { describe, expect, test } from "vitest";

import { isSameButWhitespace } from "./whitespace.ts";

describe("isSameButWhitespace", () => {
  test.each([
    {
      description: "the same text",
      isSame: true,
      left: "a b",
      right: "a b",
    },
    {
      description: "a wrapped line",
      isSame: true,
      left: "- a\n  b",
      right: "- a b",
    },
    {
      description: "CRLF line breaks and tabs",
      isSame: true,
      left: "- a\r\n\tb\r\n",
      right: "- a\n  b\n",
    },
    {
      description: "whitespace at either end",
      isSame: true,
      left: "\n a b\n",
      right: "a b",
    },
    {
      description: "a changed word",
      isSame: false,
      left: "a c",
      right: "a b",
    },
    {
      description: "a space taken out",
      isSame: false,
      left: "ab",
      right: "a b",
    },
    {
      description: "a non-breaking space",
      isSame: false,
      left: "okf guide",
      right: "okf guide",
    },
  ])("answers $isSame for $description", ({ isSame, left, right }) => {
    // Given - two texts
    // When/Then - the answer is the same whichever comes first
    expect(isSameButWhitespace({ left, right })).toBe(isSame);
    expect(isSameButWhitespace({ left: right, right: left })).toBe(isSame);
  });
});
