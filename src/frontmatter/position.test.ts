import { describe, expect, test } from "vitest";

import {
  GROWTH_FACTOR,
  LINEAR_TIME_OPTIONS,
  MAX_GROWTH_RATIO,
  measureGrowth,
  RUN_LENGTH,
} from "#test/timing";

import { findRunStart, readContentEnd } from "./position.ts";

describe("findRunStart", () => {
  test.each([
    { description: "a run of blanks", expected: 1, index: 4, text: "a \t b" },
    { description: "no run", expected: 2, index: 2, text: "ab b" },
    { description: "a run from the start", expected: 0, index: 2, text: "  b" },
    {
      description: "a run with a no-break space in it, up to that space",
      expected: 3,
      index: 4,
      text: "a \u00A0 b",
    },
  ])("finds where $description starts", ({ expected, index, text }) => {
    // When/Then - the run is made of only the characters given
    expect(
      findRunStart({ characters: new Set(["\t", " "]), index, text })
    ).toBe(expected);
  });
});

describe("readContentEnd", () => {
  test.each([
    { blank: "\n", description: "blank lines" },
    { blank: "\r\n", description: "CRLF blank lines" },
    { blank: " \t", description: "spaces and tabs" },
  ])(
    "skips back over a long run of $description in linear time",
    LINEAR_TIME_OPTIONS,
    ({ blank }) => {
      // Given - #352's probe: a long run between two keys, read up to each
      const read = (length: number): number[] => {
        const text = `title: A${blank.repeat(length)}status: draft${blank.repeat(length)}`;

        return [text.indexOf("status"), text.length].map((index) =>
          readContentEnd({ index, text })
        );
      };
      const length = RUN_LENGTH / blank.length;

      // When - where the content before each key, and before the end, ends,
      // timed at two sizes
      const ends = read(length);
      const growth = measureGrowth({
        call: read,
        size: length / GROWTH_FACTOR,
      });

      // Then - right after each value, and the time grew with the input
      expect(ends).toStrictEqual([8, 8 + RUN_LENGTH + 13]);

      expect(growth).toBeLessThan(MAX_GROWTH_RATIO);
    }
  );

  test("stops at a no-break space, which YAML reads as content", () => {
    // Given - a plain scalar ending in a no-break space, then a line break
    const text = "title: A\u00A0\n";

    // When/Then - the no-break space stays in the content
    expect(readContentEnd({ index: text.length, text })).toBe(9);
  });
});
