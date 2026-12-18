import { describe, expect, test } from "vitest";

import { inPackageJson } from "#test/config-files";

import {
  checkDisplayNames,
  describeSigner,
  findDisplayName,
  findEventDisplayName,
  readDisplayNames,
  toNameLine,
} from "./display-names.ts";

/** A combining acute accent, which composes with the letter before it. */
const ACUTE = String.fromCodePoint(0x3_01);

/** A zero-width joiner, which holds an emoji sequence together. */
const ZWJ = String.fromCodePoint(0x20_0d);

/** A right-to-left override, which would reorder the text after it. */
const RLO = String.fromCodePoint(0x20_2e);

describe("checkDisplayNames", () => {
  test("reads names and nulls, composed", () => {
    // Given - a name typed decomposed, an actor with no name, and a key
    // typed decomposed
    const value = {
      [`human:Jose${ACUTE}`]: "José",
      "human:ada": `Rene${ACUTE}e`,
      "human:bot": null,
    };

    // When/Then - every key and name composed
    expect(checkDisplayNames({ source: "package.json", value })).toStrictEqual({
      isOk: true,
      value: {
        "human:ada": "Renée",
        "human:bot": null,
        "human:José": "José",
      },
    });
  });

  test.each([
    { description: "a list", value: ["Ada"] },
    { description: "a string", value: "Ada" },
    { description: "null", value: null },
  ])("refuses $description, showing the map's shape", ({ value }) => {
    // When/Then - refused, with an example
    expect(checkDisplayNames({ source: "package.json", value })).toStrictEqual({
      isOk: false,
      reason:
        '`okf.displayNames` in package.json must map each actor to a display name, or to null for an actor shown by username only, such as `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`.',
    });
  });

  test.each([
    {
      description: "a key that isn't an actor",
      reason: "`okf.displayNames` in package.json must map actors: ",
      value: { "jj loneman": "JJ" },
    },
    {
      description: "a value that isn't a name or null",
      reason:
        '`okf.displayNames` in package.json gives "human:ada" a value that isn\'t a name or null.',
      value: { "human:ada": 7 },
    },
    {
      description: "a blank name",
      reason:
        '`okf.displayNames` in package.json gives "human:ada" a display name that is blank; use null for an actor shown by username only.',
      value: { "human:ada": "  " },
    },
    {
      description: "a name with white space at an end",
      reason:
        '`okf.displayNames` in package.json gives "human:ada" a display name that starts or ends with white space.',
      value: { "human:ada": " Ada" },
    },
    {
      description: "a name with a line break",
      reason:
        '`okf.displayNames` in package.json gives "human:ada" a display name that holds a character a name can\'t, such as a line break.',
      value: { "human:ada": "Ada\nLovelace" },
    },
    {
      description: "one actor typed two ways",
      reason:
        '`okf.displayNames` in package.json names "human:José" twice, typed two ways; keep one.',
      value: { [`human:Jose${ACUTE}`]: "A", "human:José": "B" },
    },
  ])("refuses $description, naming the entry", ({ reason, value }) => {
    // When - checking the map
    const checked = checkDisplayNames({ source: "package.json", value });

    // Then - refused, saying which entry and why
    expect(checked).toMatchObject({
      isOk: false,
      reason: expect.stringContaining(reason) as string,
    });
  });
});

describe("describeSigner", () => {
  test.each([
    {
      description: "the actor alone, with no name",
      expected: "human:ada",
      signer: { by: "human:ada" },
    },
    {
      description: "the name after the actor, in parentheses",
      expected: "human:ada (Ada Lovelace)",
      signer: { by: "human:ada", displayName: "Ada Lovelace" },
    },
    {
      description: "the actor alone, when nothing of the name is left",
      expected: "human:ada",
      signer: { by: "human:ada", displayName: RLO },
    },
  ])("says $description", ({ expected, signer }) => {
    // When/Then - one line for a terminal
    expect(describeSigner(signer)).toBe(expected);
  });
});

describe("findDisplayName", () => {
  test.each([
    {
      actor: "human:ada",
      description: "the name the map gives the actor",
      expected: "Ada Lovelace",
    },
    {
      actor: `human:Jose${ACUTE}`,
      description: "the name for an actor typed decomposed",
      expected: "José",
    },
    {
      actor: "human:bot",
      description: "nothing for null",
      expected: undefined,
    },
    {
      actor: "human:nobody",
      description: "nothing for an actor the map leaves out",
      expected: undefined,
    },
    {
      actor: "toString",
      description: "nothing for a key every object inherits",
      expected: undefined,
    },
  ])("finds $description", ({ actor, expected }) => {
    // Given - a checked map
    const displayNames = {
      "human:ada": "Ada Lovelace",
      "human:bot": null,
      "human:José": "José",
    };

    // When/Then - the actor's name, if any
    expect(findDisplayName({ actor, displayNames })).toBe(expected);
  });
});

describe("findEventDisplayName", () => {
  /** A record's events: two by the same actor, one holding a name. */
  const verifications = [
    { at: "2026-10-01T09:00:00Z", by: "human:ada" },
    {
      at: "2026-10-02T09:00:00Z",
      by: "human:ada",
      displayName: "Ada Lovelace",
    },
  ];

  test.each([
    {
      at: "2026-10-02T09:00:00Z",
      by: "human:ada",
      description: "the name of the event at that time",
      expected: "Ada Lovelace",
    },
    {
      at: "2026-10-01T09:00:00Z",
      by: "human:ada",
      description: "nothing for an event with no name",
      expected: undefined,
    },
    {
      at: "2026-10-02T09:00:00Z",
      by: "human:bob",
      description: "nothing for another actor at that time",
      expected: undefined,
    },
  ])("finds $description", ({ at, by, expected }) => {
    // When/Then - the name the sign-off holds
    expect(findEventDisplayName({ at, by, verifications })).toBe(expected);
  });

  test("finds nothing in a summary with no events read", () => {
    // When/Then - nothing to find
    expect(
      findEventDisplayName({
        at: "2026-10-02T09:00:00Z",
        by: "human:ada",
        verifications: undefined,
      })
    ).toBeUndefined();
  });
});

describe("readDisplayNames", () => {
  test.each([
    { description: "no package.json", text: undefined },
    { description: "no okf block", text: '{"name":"x"}' },
    { description: "no displayNames", text: '{"okf":{"bundles":["kb"]}}' },
  ])("reads $description as an empty map", ({ text }) => {
    // When/Then - no names
    expect(readDisplayNames(inPackageJson(text))).toStrictEqual({
      isOk: true,
      value: {},
    });
  });

  test("reads only the names, whatever else the block holds", () => {
    // Given - a block with names and a style no version accepts
    const text = JSON.stringify({
      okf: { displayNames: { "human:ada": "Ada" }, style: "wide" },
    });

    // When/Then - the names
    expect(readDisplayNames(inPackageJson(text))).toStrictEqual({
      isOk: true,
      value: { "human:ada": "Ada" },
    });
  });

  test.each([
    {
      description: "text that isn't JSON",
      reason: "package.json isn't valid JSON",
      text: "{",
    },
    {
      description: "a map that isn't one",
      reason: "`okf.displayNames` in package.json must map each actor",
      text: '{"okf":{"displayNames":[]}}',
    },
  ])("refuses $description", ({ reason, text }) => {
    // When/Then - why
    expect(readDisplayNames(inPackageJson(text))).toMatchObject({
      isOk: false,
      reason: expect.stringContaining(reason) as string,
    });
  });
});

describe("toNameLine", () => {
  test.each([
    {
      description: "a name as it is",
      expected: "Wolfgang Amadeus Mozart",
      name: "Wolfgang Amadeus Mozart",
    },
    {
      description: "each run of white space as one space",
      expected: "Ada Lovelace",
      name: "Ada \t  Lovelace",
    },
    {
      description: "a bidi override as a space",
      expected: "Ada evalvoL",
      name: `Ada${RLO}evalvoL`,
    },
    {
      description: "a joiner kept, so an emoji sequence holds",
      expected: `Ada 👩${ZWJ}💻`,
      name: `Ada 👩${ZWJ}💻`,
    },
    {
      description: "a line separator as a space",
      expected: "Ada Lovelace",
      name: "Ada Lovelace",
    },
  ])("writes $description", ({ expected, name }) => {
    // When/Then - one line
    expect(toNameLine(name)).toBe(expected);
  });

  test("cuts a long name before the character that would pass 200 code units", () => {
    // Given - 199 letters, then an emoji of two code units
    const name = `${"a".repeat(199)}😀`;

    // When/Then - the letters, then an ellipsis
    expect(toNameLine(name)).toBe(`${"a".repeat(199)}…`);
  });

  test.each([
    { description: "only hidden characters", name: RLO },
    {
      description: "a first character past 200 code units",
      name: `a${ACUTE.repeat(200)}`,
    },
  ])("shows nothing of $description", ({ name }) => {
    // When/Then - nothing left to show
    expect(toNameLine(name)).toBeUndefined();
  });
});
