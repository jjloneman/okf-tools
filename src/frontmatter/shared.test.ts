import { describe, expect, test } from "vitest";

import { findFenceProblem } from "./shared.ts";

/**
 * How many blanks a hostile line holds, the count the probe in #340 timed
 * the regex this replaced at, about 16 seconds.
 */
const BLANK_COUNT = 100_000;

/**
 * How long checking two hostile records may take, in milliseconds: far above
 * a linear trim's few, far below a quadratic regex's seconds.
 */
const TIME_BUDGET_MS = 1000;

describe("findFenceProblem", () => {
  test.each([
    { blank: "\t", description: "tabs" },
    { blank: " ", description: "spaces" },
  ])(
    "checks a line with a long run of $description inside it in linear time",
    ({ blank }) => {
      // Given - #340's probe, and the same line in a block with no close
      const line = `a${blank.repeat(BLANK_COUNT)}a`;
      const texts = [`---\n${line}\n---\n`, `---\n${line}\n`];

      // When - each is checked, and timed
      const started = performance.now();
      const problems = texts.map((text) => findFenceProblem(text));
      const elapsed = performance.now() - started;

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
