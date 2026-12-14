import { describe, expect, test } from "vitest";

import {
  decodePath,
  encodePath,
  findBodyStart,
  hasScheme,
  listFenceStarts,
  maskCode,
  maskFences,
  splitLines,
  splitMaskedLines,
} from "./markdown.ts";

describe("decodePath", () => {
  test.each([
    {
      description: "percent escapes",
      expected: "a b/c.md",
      target: "a%20b/c.md",
    },
    { description: "a plain path", expected: "a/b.md", target: "a/b.md" },
    {
      description: "a bad escape, as written",
      expected: "a%zz.md",
      target: "a%zz.md",
    },
  ])("decodes $description", ({ expected, target }) => {
    // Given/When/Then - the path decoded, or kept as written
    expect(decodePath(target)).toBe(expected);
  });
});

describe("encodePath", () => {
  test.each([
    {
      description: "a space, bare",
      expected: "a%20b/c.md",
      value: "a b/c.md",
    },
    {
      description: "what ends or cuts a bare target",
      expected: "%22%23%25%28%29%3C%3E%3F%5B%5C%5D%60.md",
      value: '"#%()<>?[\\]`.md',
    },
    {
      description: "a colon, which would read as a scheme",
      expected: "note%3Ax.md",
      value: "note:x.md",
    },
    {
      description: "a letter outside ASCII",
      expected: "café.md",
      value: "café.md",
    },
    {
      description: "a space and brackets in <…>",
      expected: "a%20(b)%23%3A.md",
      isAngled: true,
      value: "a (b)#:.md",
    },
    {
      description: "a tab as UTF-8 bytes",
      expected: "a%09b.md",
      value: "a\tb.md",
    },
  ])("encodes $description", ({ expected, isAngled = false, value }) => {
    // Given/When - the path encoded for a target or path field
    const encoded = encodePath({ isAngled, value });

    // Then - what decodePath reads back as the same path
    expect(encoded).toBe(expected);
    expect(decodePath(encoded)).toBe(value);
  });
});

describe("findBodyStart", () => {
  test.each([
    {
      description: "past the frontmatter's closing fence line",
      expected: 17,
      text: "---\ntitle: A\n---\n# A\n",
    },
    {
      description: "at the end of a closing fence with no line break",
      expected: 16,
      text: "---\ntitle: A\n---",
    },
    {
      description: "at the start of a file with no frontmatter",
      expected: 0,
      text: "# A\n",
    },
    {
      description: "past a byte order mark with no frontmatter",
      expected: 1,
      text: "﻿# A\n",
    },
  ])("finds the body $description", ({ expected, text }) => {
    // Given/When/Then - where the body starts
    expect(findBodyStart(text)).toBe(expected);
  });
});

describe("hasScheme", () => {
  test.each([
    { description: "https", isScheme: true, target: "https://example.com" },
    { description: "mailto", isScheme: true, target: "mailto:a@example.com" },
    { description: "a relative path", isScheme: false, target: "a/b.md" },
    { description: "a fragment", isScheme: false, target: "#heading" },
    { description: "a leading digit", isScheme: false, target: "1x:y" },
  ])("reads $description", ({ isScheme, target }) => {
    // Given/When/Then - whether it opens with a scheme
    expect(hasScheme(target)).toBe(isScheme);
  });
});

describe("maskCode", () => {
  test.each([
    {
      body: "See `a.md` and [B](b.md).\n",
      description: "an inline code span",
      expected: "See        and [B](b.md).\n",
    },
    {
      body: "``a ` b`` then `c`\n",
      description: "spans of different lengths, one holding a backtick",
      expected: "          then    \n",
    },
    {
      body: "a ``b` c\n",
      description: "a run with no closing run, as plain text",
      expected: "a ``b` c\n",
    },
    {
      body: "`a\nb`\n",
      description: "a span that would close on the next line",
      expected: "`a\nb`\n",
    },
    {
      body: "```\n[A](a.md)\n```\n[B](b.md)\r\n",
      description: "fenced code, with every offset kept",
      expected: "   \n         \n   \n[B](b.md)\r\n",
    },
    { body: "", description: "an empty body", expected: "" },
  ])("blanks out $description", ({ body, expected }) => {
    // Given/When - masking the code
    const masked = maskCode(body);

    // Then - the code blanked, at the same length
    expect(masked).toBe(expected);
    expect(masked).toHaveLength(body.length);
  });
});

describe("listFenceStarts", () => {
  test.each([
    {
      body: "a\n```sql\nx\n```\n```\ny\n```\n",
      description: "two fences, one right after the other",
      expected: [1, 4],
    },
    {
      body: "~~~~\n```\nx\n~~~~\n",
      description: "a fence that holds another fence's mark",
      expected: [0],
    },
    {
      body: "```\nnever closed\n",
      description: "a fence that never closes",
      expected: [0],
    },
    {
      body: "no code\n",
      description: "no fence",
      expected: [],
    },
  ])("lists $description", ({ body, expected }) => {
    // Given/When/Then - the 0-based line each fence opens on
    expect(listFenceStarts(body)).toStrictEqual(expected);
  });
});

describe("maskFences", () => {
  test.each([
    {
      body: "~~~~\n```\nx\n~~~~\nafter\n",
      description: "a fence closed only by its own mark",
      expected: "    \n   \n \n    \nafter\n",
    },
    {
      body: "```\nx\n``\ny\n",
      description: "a fence a shorter mark doesn't close",
      expected: "   \n \n  \n \n",
    },
    {
      body: "`a` b\n",
      description: "nothing outside a fence",
      expected: "`a` b\n",
    },
  ])("masks $description", ({ body, expected }) => {
    // Given/When/Then - only the fenced lines blanked
    expect(maskFences(body)).toBe(expected);
  });
});

describe("splitLines", () => {
  test.each([
    { description: "empty text", expected: [], text: "" },
    {
      description: "mixed line breaks and a last line without one",
      expected: [
        { content: "a", ending: "\n" },
        { content: "b", ending: "\r\n" },
        { content: "c", ending: "" },
      ],
      text: "a\nb\r\nc",
    },
  ])("splits $description", ({ expected, text }) => {
    // Given/When/Then - each line with its own line break
    expect(splitLines(text)).toStrictEqual(expected);
  });
});

describe("splitMaskedLines", () => {
  test.each([
    { body: "", description: "an empty body", expected: [] },
    {
      body: "See `a`\r\n```\nx\n```\nend",
      description: "mixed line breaks, a fence and a last line without one",
      expected: [
        { content: "See `a`", ending: "\r\n", masked: "See    " },
        { content: "```", ending: "\n", masked: "   " },
        { content: "x", ending: "\n", masked: " " },
        { content: "```", ending: "\n", masked: "   " },
        { content: "end", ending: "", masked: "end" },
      ],
    },
  ])("splits $description", ({ body, expected }) => {
    // Given/When/Then - each line beside the same line of its masked text
    expect(splitMaskedLines({ body, masked: maskCode(body) })).toStrictEqual(
      expected
    );
  });

  test("pairs each line with a mask of fences alone", () => {
    // Given - a body with inline code and a fence, masked as okf index does
    const body = "See `a`\n```\nx\n```\n";

    // When - splitting it beside its fence mask
    const lines = splitMaskedLines({ body, masked: maskFences(body) });

    // Then - the inline span kept, and the fence's lines blank
    expect(lines.map(({ masked }) => masked)).toStrictEqual([
      "See `a`",
      "   ",
      " ",
      "   ",
    ]);
  });
});
