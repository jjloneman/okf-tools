import { describe, expect, test } from "vitest";

import { RUN_LENGTH, TIME_BUDGET_MS, timeCall } from "#test/timing";

import { findFenceProblem, findRunStart, readContentEnd } from "./shared.ts";

describe("findFenceProblem", () => {
  test.each([
    { blank: "\t", description: "tabs" },
    { blank: " ", description: "spaces" },
  ])(
    "checks a line with a long run of $description inside it in linear time",
    ({ blank }) => {
      // Given - #340's probe, and the same line in a block with no close
      const line = `a${blank.repeat(RUN_LENGTH)}a`;
      const texts = [`---\n${line}\n---\n`, `---\n${line}\n`];

      // When - each is checked, and timed
      const { elapsed, result: problems } = timeCall(() =>
        texts.map((text) => findFenceProblem(text))
      );

      /*
       * Then - the same problems as ever, well inside the budget.
       *
       * - Its callers pass only text `splitFrontmatter` found no block in, so
       *   on the probe, whose fences read clean, it falls through to the
       *   lone carriage return.
       */
      expect(problems).toStrictEqual([
        "a line in the frontmatter or its fences ends in a lone carriage return; only LF and CRLF line breaks are read",
        "the frontmatter has no closing `---` line",
      ]);

      expect(elapsed).toBeLessThan(TIME_BUDGET_MS);
    }
  );

  test.each([
    {
      description: "spaces and tabs around the opening fence",
      problem:
        'the opening fence must be `---` alone on its line, not " \\t--- \\t"',
      text: " \t--- \t\ntype: Decision\n---\n",
    },
    {
      description: "a line of only spaces and tabs before the fence",
      problem:
        "the opening `---` must be the first line, with no blank line before it",
      text: " \t \n---\ntype: Decision\n---\n",
    },
    {
      description: "spaces and tabs around the closing fence",
      problem:
        'the closing fence must be `---` alone on its line, not "\\t--- "',
      text: "---\ntype: Decision\n\t--- \n",
    },
    {
      description: "a no-break space before the fence, which isn't a blank",
      problem: undefined,
      text: "\u00A0---\ntype: Decision\n---\n",
    },
  ])("trims only spaces and tabs: $description", ({ problem, text }) => {
    // When/Then - blanks are spaces and tabs, and nothing else
    expect(findFenceProblem(text)).toBe(problem);
  });
});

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
    ({ blank }) => {
      // Given - #352's probe: a long run between two keys, read up to each
      const run = blank.repeat(RUN_LENGTH / blank.length);
      const text = `title: A${run}status: draft${run}`;

      // When - where the content before each key, and before the end, ends
      const { elapsed, result: ends } = timeCall(() =>
        [text.indexOf("status"), text.length].map((index) =>
          readContentEnd({ index, text })
        )
      );

      // Then - right after each value, well inside the budget
      expect(ends).toStrictEqual([8, 8 + run.length + 13]);

      expect(elapsed).toBeLessThan(TIME_BUDGET_MS);
    }
  );

  test("stops at a no-break space, which YAML reads as content", () => {
    // Given - a plain scalar ending in a no-break space, then a line break
    const text = "title: A\u00A0\n";

    // When/Then - the no-break space stays in the content
    expect(readContentEnd({ index: text.length, text })).toBe(9);
  });
});
