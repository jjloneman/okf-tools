import { describe, expect, test } from "vitest";

import { findParseProblem } from "./parse-problems.ts";
import { parseFrontmatter } from "./shared.ts";

describe("findParseProblem", () => {
  test("finds nothing in a block that loads", () => {
    // Given - a block PyYAML loads
    const text = "type: Decision\n";

    // When/Then - no problem
    expect(
      findParseProblem({ doc: parseFrontmatter(text), text })
    ).toBeUndefined();
  });

  test.each([
    {
      description: "a syntax error, at the parser's position",
      expected: {
        index: 9,
        isDuplicateKey: false,
        reason: expect.stringMatching(/^Flow sequence/u) as unknown,
      },
      text: "tags: [a\n",
    },
    {
      description: "an alias whose anchor isn't set, at its `*`",
      expected: {
        index: 7,
        isDuplicateKey: false,
        reason: "the alias `*t` names no anchor set before it",
      },
      text: "title: *t\n",
    },
    {
      description: "an anchor set again, at its second `&`, not a comment's",
      expected: {
        index: 30,
        isDuplicateKey: false,
        reason: "the anchor `&t` is set a second time",
      },
      text: "title: &t A # &t\ndescription: &t B\n",
    },
    {
      description: "a key given twice, when nothing else is wrong",
      expected: {
        index: 15,
        isDuplicateKey: true,
        reason: "Map keys must be unique",
      },
      text: "type: Decision\ntype: Note\n",
    },
    {
      description: "an alias before a key given twice, as PyYAML reads first",
      expected: {
        index: 7,
        isDuplicateKey: false,
        reason: "the alias `*t` names no anchor set before it",
      },
      text: "title: *t\ntype: a\ntype: b\n",
    },
  ])("finds $description", ({ expected, text }) => {
    // When - looking for what stops the block loading
    const problem = findParseProblem({ doc: parseFrontmatter(text), text });

    // Then - the first problem PyYAML meets, where it starts in the block
    expect(problem).toStrictEqual(expected);
  });
});
