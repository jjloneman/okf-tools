import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { isTrivia, parseJsonc, tokenizeJsonc } from "./jsonc.ts";

/** The fixed seed and run count of the properties. */
const RUN_OPTIONS = { numRuns: 500, seed: 505 };

/** Text built from the characters JSON with comments gives meaning to. */
const JSONC_TEXT = fc
  .array(
    fc.constantFrom(
      "{",
      "}",
      "[",
      "]",
      ":",
      ",",
      '"',
      "\\",
      "/",
      "*",
      " ",
      "\n",
      "a",
      "1",
      "true"
    ),
    { maxLength: 40 }
  )
  .map((parts) => parts.join(""));

describe("parseJsonc", () => {
  test.each([
    {
      description: "plain JSON",
      expected: { a: [1, true, null] },
      text: '{ "a": [1, true, null] }',
    },
    {
      description: "line and block comments",
      expected: { a: 1, b: "//not a comment", c: "/* nor this */" },
      text: [
        "// The settings.",
        "{",
        '  "a": 1, // one',
        "  /* two",
        "     lines */",
        '  "b": "//not a comment",',
        '  "c": "/* nor this */"',
        "}",
      ].join("\n"),
    },
    {
      description: "trailing commas, past a comment",
      expected: { a: [1, 2], b: {} },
      text: '{ "a": [1, 2,], "b": {}, // last\n}',
    },
    {
      description: "trailing commas after a string, an array and an object",
      expected: [["a"], [{}]],
      text: '[["a",], [{},],]',
    },
    {
      description: "a byte order mark",
      expected: { a: 1 },
      text: '\u{FEFF}{ "a": 1 }',
    },
    {
      description: "an escaped quote and backslash",
      expected: { a: 'say "hi" \\' },
      text: String.raw`{ "a": "say \"hi\" \\" }`,
    },
    {
      description: "the shortest block comment",
      expected: [1],
      text: "/**/[1]",
    },
  ])("reads $description", ({ expected, text }) => {
    // When/Then - the value
    expect(parseJsonc(text)).toStrictEqual({ isOk: true, value: expected });
  });

  test.each([
    { description: "a block comment that never ends", text: '{ "a": 1 } /* x' },
    { description: "a bare opener", text: "[1] /*" },
    { description: "an opener and a slash", text: "[1] /*/" },
  ])("refuses $description, naming its offset", ({ text }) => {
    // When/Then - where the comment opens
    expect(parseJsonc(text)).toStrictEqual({
      isOk: false,
      reason: `a comment at offset ${String(text.indexOf("/*"))} never ends`,
    });
  });

  test.each([
    { description: "a missing value", text: '{ "a": }' },
    { description: "a string that never ends", text: '{ "a": "b }' },
    { description: "a lone comma", text: "[,]" },
    { description: "a comma after a colon", text: '{ "a": , }' },
    { description: "a comma that opens the text", text: ",]" },
    { description: "two trailing commas", text: "[1,,]" },
    { description: "single quotes", text: "{ 'a': 1 }" },
  ])("refuses $description as JSON.parse does", ({ text }) => {
    // When - reading it
    const parsed = parseJsonc(text);

    // Then - JSON.parse's reason
    expect(parsed).toStrictEqual({
      isOk: false,
      reason: expect.any(String) as unknown,
    });
  });

  test("names the offset of an error past a comment holding an emoji", () => {
    // Given - a stray value after a comment whose emoji takes two units
    const text = '{ /* \u{1F600} */ "a": 1 x }';

    // When - reading it
    const parsed = parseJsonc(text);

    // Then - JSON.parse's reason, at the stray value's own offset
    expect(parsed).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(
        `position ${String(text.indexOf("x"))}`
      ) as unknown,
    });
  });
});

describe("tokenizeJsonc", () => {
  test("covers the whole text, one token after another", () => {
    // Given - every kind of token
    const text = '{ "a": -1.5e3, // c\n "b": [true] /* d */ }';

    // When - splitting it
    const tokens = tokenizeJsonc(text);

    // Then - each kind, end to end
    expect(
      tokens.map(({ end, kind, start }) => [kind, text.slice(start, end)])
    ).toStrictEqual([
      ["punctuation", "{"],
      ["space", " "],
      ["string", '"a"'],
      ["punctuation", ":"],
      ["space", " "],
      ["value", "-1.5e3"],
      ["punctuation", ","],
      ["space", " "],
      ["comment", "// c"],
      ["space", "\n "],
      ["string", '"b"'],
      ["punctuation", ":"],
      ["space", " "],
      ["punctuation", "["],
      ["value", "true"],
      ["punctuation", "]"],
      ["space", " "],
      ["comment", "/* d */"],
      ["space", " "],
      ["punctuation", "}"],
    ]);
  });

  test.each([
    { description: "a value", expected: "value", text: "null" },
    { description: "a line comment", expected: "comment", text: "// x" },
    { description: "a string", expected: "string", text: '"x' },
  ])("runs $description to the end of the text", ({ expected, text }) => {
    // When/Then - one token over all of it
    expect(tokenizeJsonc(text)).toStrictEqual([
      { end: text.length, kind: expected, start: 0 },
    ]);
  });
});

describe("JSON with comments, over any text", () => {
  test("tokenizes the whole text, each token one or more characters", () => {
    fc.assert(
      fc.property(JSONC_TEXT, (text) => {
        // When - splitting it
        const tokens = tokenizeJsonc(text);

        // Then - the tokens meet end to end, from 0 to the text's end
        expect(tokens.every(({ end, start }) => end > start)).toBe(true);

        expect(tokens.map(({ start }) => start)).toStrictEqual(
          tokens.map((_token, index) => tokens[index - 1]?.end ?? 0)
        );

        expect(tokens.at(-1)?.end ?? 0).toBe(text.length);
      }),
      RUN_OPTIONS
    );
  });

  test("never throws, and reads plain JSON as JSON.parse does", () => {
    fc.assert(
      fc.property(fc.json(), JSONC_TEXT, (json, text) => {
        // When/Then - an outcome for any text, and JSON's own value for JSON
        expect(() => parseJsonc(text)).not.toThrow();

        expect(parseJsonc(json)).toStrictEqual({
          isOk: true,
          value: JSON.parse(json) as unknown,
        });
      }),
      RUN_OPTIONS
    );
  });
});

describe("isTrivia", () => {
  test.each([
    { expected: true, kind: "comment" as const },
    { expected: true, kind: "space" as const },
    { expected: false, kind: "string" as const },
  ])("says $kind is trivia: $expected", ({ expected, kind }) => {
    // When/Then - whether it carries a value
    expect(isTrivia({ end: 1, kind, start: 0 })).toBe(expected);
  });
});
