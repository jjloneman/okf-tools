import { describe, expect, test } from "vitest";

import { expandPreset, HOUSE_PRESETS } from "./house-rules-preset.ts";

/** The `recommended` preset's own settings. */
const RECOMMENDED = HOUSE_PRESETS.recommended ?? {};

describe("expandPreset", () => {
  test("reads a preset's name as its settings", () => {
    // When - expanding the name alone
    const expanded = expandPreset("recommended");

    // Then - the preset's eleven rules, each at error
    expect(expanded).toStrictEqual({ isOk: true, settings: RECOMMENDED });
    expect(Object.keys(RECOMMENDED)).toHaveLength(11);
  });

  test("reads an object with no extends as it is", () => {
    // Given - plain settings
    const value = { "tags-sorted": "warn", wikilink: "error" };

    // When/Then - the same settings
    expect(expandPreset(value)).toStrictEqual({
      isOk: true,
      settings: value,
    });
  });

  test("lays a repo's own settings over the preset it extends", () => {
    // Given - a level, a level with options, and off, over the preset
    const value = {
      extends: "recommended",
      "key-order": ["warn", { order: ["title"] }],
      "tags-layout": "off",
      "tags-sorted": "warn",
      wikilink: "warn",
    };

    // When - expanding it
    const expanded = expandPreset(value);

    // Then - each override wins, the rest as the preset has them
    expect(expanded).toStrictEqual({
      isOk: true,
      settings: {
        ...RECOMMENDED,
        "key-order": ["warn", { order: ["title"] }],
        "tags-layout": "off",
        "tags-sorted": "warn",
        wikilink: "warn",
      },
    });
  });

  test.each([
    {
      description: "keeps the preset's options under a level alone",
      expected: ["warn", { layout: "block" }],
      rule: "tags-layout",
    },
    {
      description: "keeps a level alone for a rule with no options",
      expected: "warn",
      rule: "index-entry-order",
    },
  ])("$description", ({ expected, rule }) => {
    // Given - the rule turned down to warn over the preset
    const value = { extends: "recommended", [rule]: "warn" };

    // When - expanding it
    const expanded = expandPreset(value);

    // Then - the level changed, the options as the preset has them
    expect(expanded.isOk && expanded.settings[rule]).toStrictEqual(expected);
  });

  test.each([
    {
      description: "a value that's neither text nor an object",
      reason: 'must be "recommended" or an object of rule levels.',
      value: ["recommended"],
    },
    {
      description: "an extends that isn't text",
      reason: 'must name a preset in "extends", such as "recommended".',
      value: { extends: ["recommended"] },
    },
    {
      description: "an unknown preset by name",
      reason: 'names no preset "strict"; the one preset is "recommended".',
      value: "strict",
    },
    {
      description: "an unknown preset in extends",
      reason: 'names no preset "strict"; the one preset is "recommended".',
      value: { extends: "strict" },
    },
    {
      description: "a name an object inherits but doesn't hold",
      reason: 'names no preset "toString"; the one preset is "recommended".',
      value: "toString",
    },
  ])("refuses $description", ({ reason, value }) => {
    // When/Then - refused, with why
    expect(expandPreset(value)).toStrictEqual({ isOk: false, reason });
  });
});
