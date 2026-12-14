import { describe, expect, test } from "vitest";
import { parseDocument } from "yaml";

import { SIGNED_AT, VERIFIED_BY, VERIFY_OPTIONS } from "#test/records";

import {
  checkMeaning,
  isSameMeaning,
  toQuoted,
  writeQuoted,
} from "./meaning.ts";

/**
 * A document whose aliases expand past the parser's limit, a million
 * scalars from six lines, though no key repeats.
 */
const ALIAS_BOMB = ["a: &a [x, x, x, x, x, x, x, x, x, x]"]
  .concat(
    ["b", "c", "d", "e", "f"].map(
      (name, index) =>
        `${name}: &${name} [${Array.from(
          { length: 10 },
          () => `*${"abcde".charAt(index)}`
        ).join(", ")}]`
    )
  )
  .join("\n");

describe("checkMeaning", () => {
  test.each([
    {
      description: "the draft left as it was",
      edited: `status: draft\nverified: { by: ${VERIFIED_BY}, at: ${SIGNED_AT} }\ntitle: T`,
    },
    {
      description: "another field changed",
      edited: `status: stable\nverified: { by: ${VERIFIED_BY}, at: ${SIGNED_AT} }\ntitle: U`,
    },
  ])("names a result with $description", ({ edited }) => {
    // Given - a draft, and an edited version that means something else
    const doc = parseDocument("status: draft\ntitle: T", {
      schema: "failsafe",
    });

    const editedDoc = parseDocument(edited, { schema: "failsafe" });

    // When - checking the edit's meaning
    const problem = checkMeaning({
      ...VERIFY_OPTIONS,
      doc,
      editedDoc,
      isList: false,
      shouldAppend: true,
    });

    // Then - the difference named
    expect(problem).toBe(
      "the edit would change more than the status and the sign-off"
    );
  });

  test("tells a null from an empty string", () => {
    // Given - a null, and an edit that made it the empty string
    const doc = parseDocument("a:\nstatus: stable", { schema: "failsafe" });
    const editedDoc = parseDocument(
      `a: ''\nstatus: stable\nverified: { by: ${VERIFIED_BY}, at: ${SIGNED_AT} }`,
      { schema: "failsafe" }
    );

    // When - checking the edit's meaning
    const problem = checkMeaning({
      ...VERIFY_OPTIONS,
      doc,
      editedDoc,
      isList: false,
      shouldAppend: true,
    });

    // Then - the difference named, though failsafe reads both as ""
    expect(problem).toBe(
      "the edit would change more than the status and the sign-off"
    );
  });

  test("names a result that isn't valid YAML", () => {
    // Given - a draft, and an edited version that doesn't parse
    const doc = parseDocument("status: draft", { schema: "failsafe" });
    const editedDoc = parseDocument("status: [stable", { schema: "failsafe" });

    // When - checking the edit's meaning
    const problem = checkMeaning({
      ...VERIFY_OPTIONS,
      doc,
      editedDoc,
      isList: false,
      shouldAppend: true,
    });

    // Then - the broken YAML named, before any comparison
    expect(problem).toBe("the edit would leave the frontmatter invalid YAML");
  });
});

describe("toQuoted", () => {
  test.each([
    { description: "plain text", expected: '"A title"', text: "A title" },
    {
      description: "a double quote",
      expected: `'Say "hi"'`,
      text: 'Say "hi"',
    },
    {
      description: "a double quote and a single quote",
      expected: `'It''s "it"'`,
      text: `It's "it"`,
    },
    {
      description: "a double quote and a backslash",
      expected: String.raw`"a\\b \"c\""`,
      text: String.raw`a\b "c"`,
    },
    {
      description: "a double quote and a tab",
      expected: String.raw`"a\t\"b\""`,
      text: 'a\t"b"',
    },
    {
      description: "a double quote and a line break",
      expected: String.raw`"a\n\"b\""`,
      text: 'a\n"b"',
    },
    {
      description: "a long text with a double quote and a line break",
      expected: String.raw`"a first paragraph long enough to fold, with \"q\"\nand a second"`,
      text: 'a first paragraph long enough to fold, with "q"\nand a second',
    },
  ])("quotes $description as Prettier keeps it", ({ expected, text }) => {
    // When/Then - written in the quotes Prettier leaves alone
    expect(writeQuoted(toQuoted(text))).toBe(expected);
    expect(writeQuoted(text)).toBe(expected);
  });
});

describe("isSameMeaning", () => {
  test.each([
    {
      description: "the same text",
      isSame: true,
      left: "title: A",
      right: "title: A",
    },
    {
      description: "a value quoted one way or another",
      isSame: true,
      left: "title: A\nat: 2026-10-01T15:00:00Z",
      right: "title: 'A'\nat: \"2026-10-01T15:00:00Z\"",
    },
    {
      description: "another value",
      isSame: false,
      left: "title: A",
      right: "title: B",
    },
    {
      description: "a number quoted, which reads as text",
      isSame: false,
      left: "title: 1.0",
      right: 'title: "1.0"',
    },
    {
      description: "invalid YAML on one side",
      isSame: false,
      left: "title: A",
      right: "title: [A",
    },
    {
      description: "an anchor set twice on one side",
      isSame: false,
      left: "a: &x 1\nb: &x 2",
      right: "a: &x 1\nb: &y 2",
    },
    {
      description: "aliases past the parser's limit",
      isSame: false,
      left: ALIAS_BOMB,
      right: ALIAS_BOMB.replace("[x,", '["x",'),
    },
  ])("is $isSame for $description", ({ isSame, left, right }) => {
    // When/Then - whether they mean the same
    expect(isSameMeaning({ left, right })).toBe(isSame);
  });
});
