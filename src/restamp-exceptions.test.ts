import { describe, expect, expectTypeOf, test } from "vitest";

import {
  listExceptions,
  listReorders,
  type NonEmptyList,
  OWNED_RESTAMP_EXCEPTIONS,
  RESTAMP_EXCEPTION_LIST,
  RESTAMP_EXCEPTIONS,
  RESTAMP_REORDERS,
} from "./restamp-exceptions.ts";
import { TAG_RULES } from "./tag-rules.ts";

describe("restamp exceptions", () => {
  test.each([
    {
      description: "names the parts bare",
      expected: [
        "`tags`, the order of `sources`, the order of top-level keys, or",
        "several of these",
      ].join(" "),
      phrase: RESTAMP_EXCEPTIONS,
    },
    {
      description: "names the parts as the record's own",
      expected: [
        "its `tags`, the order of its `sources`, the order of its top-level",
        "keys, or several of these",
      ].join(" "),
      phrase: OWNED_RESTAMP_EXCEPTIONS,
    },
    {
      description: "names only the reorders",
      expected: "a reorder of `sources` or of the top-level keys",
      phrase: RESTAMP_REORDERS,
    },
  ])("$description", ({ expected, phrase }) => {
    // Given - one of the shared phrases

    // When/Then - it reads as every sentence that quotes it expects
    expect(phrase).toBe(expected);
  });

  test("names `tags` first, as the tag rules write it by hand", () => {
    // Given - the list, whose type holds `tags` first and the reorders after

    // When - its first entry is read
    const [{ bare }] = RESTAMP_EXCEPTION_LIST;

    // Then - it's the `tags` the tag rules' sentence names
    expect(bare).toBe("`tags`");
    expect(TAG_RULES).toContain(`**A change to ${bare} alone keeps`);
  });
});

describe("listExceptions", () => {
  test("takes no empty list", () => {
    // Given - an empty list of edits

    // When/Then - the type of what it lists refuses it
    expectTypeOf<[]>().not.toExtend<Parameters<typeof listExceptions>[0]>();
  });

  test.each<{
    /** What the row lists. @example "one edit alone" */
    description: string;

    /** The edits to list. @example ["a", "b"] */
    edits: NonEmptyList<string>;

    /** The phrase they read as. @example "a or b, or both" */
    expected: string;
  }>([
    { description: "one edit alone", edits: ["a"], expected: "a" },
    {
      description: "two edits, or both",
      edits: ["a", "b"],
      expected: "a or b, or both",
    },
    {
      description: "three edits, or several of these",
      edits: ["a", "b", "c"],
      expected: "a, b, c, or several of these",
    },
    {
      description: "four edits, or several of these",
      edits: ["a", "b", "c", "d"],
      expected: "a, b, c, d, or several of these",
    },
  ])("lists $description", ({ edits, expected }) => {
    // Given - a list of edits

    // When - they are listed as one phrase
    const phrase = listExceptions(edits);

    // Then - it reads as an English list that allows any mix of them
    expect(phrase).toBe(expected);
  });
});

describe("listReorders", () => {
  test("takes no empty list", () => {
    // Given - an empty list of reorders

    // When/Then - the type of what it lists refuses it
    expectTypeOf<[]>().not.toExtend<Parameters<typeof listReorders>[0]>();
  });

  test.each<{
    /** What the row lists. @example "one reorder" */
    description: string;

    /** The phrase they read as. @example "a reorder of a" */
    expected: string;

    /** The objects reordered, each opening with `of`. @example ["of a"] */
    objects: NonEmptyList<string>;
  }>([
    {
      description: "one reorder",
      expected: "a reorder of a",
      objects: ["of a"],
    },
    {
      description: "two reorders",
      expected: "a reorder of a or of b",
      objects: ["of a", "of b"],
    },
    {
      description: "three reorders",
      expected: "a reorder of a, of b, or of c",
      objects: ["of a", "of b", "of c"],
    },
  ])("lists $description", ({ expected, objects }) => {
    // Given - what each reorder reorders

    // When - they are listed as one reorder phrase
    const phrase = listReorders(objects);

    // Then - it reads as an English list after "a reorder"
    expect(phrase).toBe(expected);
  });
});
