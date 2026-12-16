import { describe, expect, expectTypeOf, test } from "vitest";

import {
  listExceptions,
  listOtherEdits,
  listReorders,
  type NonEmptyList,
  OWNED_RESTAMP_EXCEPTIONS,
  RESTAMP_EXCEPTION_LIST,
  RESTAMP_EXCEPTIONS,
  RESTAMP_OTHER_EDITS,
} from "./restamp-exceptions.ts";
import { TAG_RULES } from "./tag-rules.ts";

describe("restamp exceptions", () => {
  test.each([
    {
      description: "names the parts bare",
      expected: [
        "`tags`, the order of `sources`, the order of top-level keys,",
        "`stale_after`, a",
        "`sources` path, in its entry's `resource` and `title`, that follows",
        "its file's rename with no change but a module's layout and where its",
        "imports come from, a `sources` entry added, or repointed in its",
        "`resource` and `title`, that follows a split which only moved",
        "declarations, to the modules that took them, a GitHub permalink in a",
        "`sources` entry's `resource`, re-pinned to another commit with",
        "nothing else in the entry changed, a trivial edit",
        "(formatting, whitespace, or link repair), or several of these",
      ].join(" "),
      phrase: RESTAMP_EXCEPTIONS,
    },
    {
      description: "names the parts as the record's own",
      expected: [
        "its `tags`, the order of its `sources`, the order of its top-level",
        "keys, its `stale_after`,",
        "a path in one of its `sources` entries, in the `resource` and",
        "`title`, that follows its file's rename with no change but a module's",
        "layout and where its imports come from, one of its `sources` entries",
        "added, or repointed in the `resource` and `title`, that follows a",
        "split which only moved declarations, to the modules that took them, a",
        "GitHub permalink in the `resource` of one of its `sources` entries,",
        "re-pinned to another commit with nothing else in the entry changed, a",
        "trivial edit to it",
        "(formatting, whitespace, or link repair), or several of these",
      ].join(" "),
      phrase: OWNED_RESTAMP_EXCEPTIONS,
    },
    {
      description: "names the edits other than to `tags`",
      expected: [
        "a reorder of `sources` or of the top-level keys, or `stale_after`,",
        "or a `sources` path,",
        "in its entry's `resource` and `title`, that follows its file's rename",
        "with no change but a module's layout and where its imports come from,",
        "or a `sources` entry added, or repointed in its `resource` and",
        "`title`, that follows a split which only moved declarations, to the",
        "modules that took them,",
        "or a GitHub permalink in a `sources` entry's `resource`, re-pinned to",
        "another commit with nothing else in the entry changed,",
        "or a trivial edit (formatting, whitespace, or link repair)",
      ].join(" "),
      phrase: RESTAMP_OTHER_EDITS,
    },
  ])("$description", ({ expected, phrase }) => {
    // Given - one of the shared phrases

    // When/Then - it reads as every sentence that quotes it expects
    expect(phrase).toBe(expected);
  });

  test("names `tags` first, as the tag rules write it by hand", () => {
    // Given - the list, built with `tags` first and the other edits after

    // When - its first entry is read
    const [{ bare }] = RESTAMP_EXCEPTION_LIST;

    // Then - it's the `tags` the tag rules' sentence names
    expect(bare).toBe("`tags`");
    expect(TAG_RULES).toContain(`**A change to ${bare} alone keeps`);
  });
});

describe("RESTAMP_OTHER_EDITS", () => {
  test("names every edit in the list but `tags`", () => {
    // Given - every entry after `tags`, each as the tag rules name it
    const [, ...others] = RESTAMP_EXCEPTION_LIST;
    const phrases = others.map((entry) =>
      "reorderOf" in entry ? entry.reorderOf : entry.bare
    );

    // When/Then - the tag rules' phrase names each one
    for (const phrase of phrases) {
      expect(RESTAMP_OTHER_EDITS).toContain(phrase);
    }
  });
});

describe("listOtherEdits", () => {
  test.each<{
    /** The row's name. @example "the rest alone" */
    description: string;

    /** The edits after `tags`. @example `[{ bare: "y", owned: "its y" }]` */
    edits: Parameters<typeof listOtherEdits>[0];

    /** The phrase. @example "y, or z" */
    expected: string;
  }>([
    {
      description: "the reorders as one phrase, then the rest",
      edits: [
        { bare: "x", owned: "its x", reorderOf: "of x" },
        { bare: "y", owned: "its y", reorderOf: "of y" },
        { bare: "z", owned: "its z" },
      ],
      expected: "a reorder of x or of y, or z",
    },
    {
      description: "the rest alone when there are no reorders",
      edits: [
        { bare: "y", owned: "its y" },
        { bare: "z", owned: "its z" },
      ],
      expected: "y, or z",
    },
  ])("lists $description", ({ edits, expected }) => {
    // Given/When - the edits after `tags`
    const phrase = listOtherEdits(edits);

    // Then - one phrase, the reorders first
    expect(phrase).toBe(expected);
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
