import { describe, expect, test } from "vitest";

import {
  GROWTH_FACTOR,
  LINEAR_TIME_OPTIONS,
  MAX_GROWTH_RATIO,
  measureGrowth,
  RUN_LENGTH,
} from "#test/timing";

import { findFenceProblem } from "./fence.ts";

describe("findFenceProblem", () => {
  test.each([
    { blank: "\t", description: "tabs" },
    { blank: " ", description: "spaces" },
  ])(
    "checks a line with a long run of $description inside it in linear time",
    LINEAR_TIME_OPTIONS,
    ({ blank }) => {
      // Given - #340's probe, and the same line in a block with no close
      const check = (length: number): (string | undefined)[] => {
        const line = `a${blank.repeat(length)}a`;

        return [`---\n${line}\n---\n`, `---\n${line}\n`].map((text) =>
          findFenceProblem(text)
        );
      };

      // When - each is checked, and timed at two sizes
      const problems = check(RUN_LENGTH);
      const growth = measureGrowth({
        call: check,
        size: RUN_LENGTH / GROWTH_FACTOR,
      });

      /*
       * Then - the same problems as ever, and the time grew with the input.
       *
       * - Its callers pass only text `splitFrontmatter` found no block in, so
       *   on the probe, whose fences read clean, it falls through to the
       *   lone carriage return.
       */
      expect(problems).toStrictEqual([
        "a line in the frontmatter or its fences ends in a lone carriage return; only LF and CRLF line breaks are read",
        "the frontmatter has no closing `---` line",
      ]);

      expect(growth).toBeLessThan(MAX_GROWTH_RATIO);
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
