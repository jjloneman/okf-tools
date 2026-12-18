import { describe, expect, expectTypeOf, test } from "vitest";

import { ISSUES } from "#test/house-rules";

import {
  type HouseRuleName,
  type HouseRules,
  readHouseRules,
} from "./house-rules-config.ts";

/** Why `readHouseRules` refuses `issue-links` without a usable `url`. */
const ISSUE_LINKS_REASON =
  '`okf.rules` in package.json: "issue-links" needs the URL an issue\'s number follows, ending in "/", as [level, { "url": "https://github.com/<owner>/<repo>/issues/" }].';

/** The rules `"recommended"` turns on, as `readHouseRules` reads them. */
const RECOMMENDED_RULES: HouseRules = {
  "index-entry-missing": "error",
  "index-entry-order": "error",
  "index-entry-stale": "error",
  "key-order": {
    level: "error",
    order: ["type", "title", "description", "resource", "tags"],
  },
  "link-definitions-sorted": "error",
  "sources-sorted": "error",
  "tags-layout": { layout: "block", level: "error" },
  "tags-sorted": "error",
  "text-quoted": "error",
  "trust-quoted": "error",
  "unsigned-not-draft": "error",
};

describe("readHouseRules", () => {
  test.each([
    { description: "no rules", expected: {}, value: undefined },
    {
      description: "a level",
      expected: { wikilink: "warn" },
      value: { wikilink: "warn" },
    },
    { description: "off", expected: {}, value: { wikilink: "off" } },
    {
      description: "a level in a list",
      expected: { wikilink: "error" },
      value: { wikilink: ["error"] },
    },
    {
      description: "tags-count's defaults",
      expected: { "tags-count": { level: "warn", max: 10, min: 5 } },
      value: { "tags-count": "warn" },
    },
    {
      description: "tags-count's bounds",
      expected: { "tags-count": { level: "warn", max: 3, min: 3 } },
      value: { "tags-count": ["warn", { max: 3, min: 3 }] },
    },
    {
      description: "tags-layout's default",
      expected: { "tags-layout": { layout: "any", level: "warn" } },
      value: { "tags-layout": "warn" },
    },
    {
      description: "tags-layout's layout",
      expected: { "tags-layout": { layout: "block", level: "error" } },
      value: { "tags-layout": ["error", { layout: "block" }] },
    },
    {
      description: "issue-links' url",
      expected: { "issue-links": { level: "error", url: ISSUES } },
      value: { "issue-links": ["error", { url: ISSUES }] },
    },
    {
      description: "key-order's order",
      expected: { "key-order": { level: "warn", order: ["type", "title"] } },
      value: { "key-order": ["warn", { order: ["type", "title"] }] },
    },
    {
      description: "tags-vocabulary's tags",
      expected: { "tags-vocabulary": { level: "warn", tags: ["a", "b"] } },
      value: { "tags-vocabulary": ["warn", { tags: ["a", "b"] }] },
    },
    {
      description: "a rule turned off with options",
      expected: {},
      value: { "tags-vocabulary": ["off", { tags: [] }] },
    },
    {
      description: "the recommended preset",
      expected: RECOMMENDED_RULES,
      value: "recommended",
    },
    {
      description: "the recommended-tags preset, with tags-count's defaults",
      expected: {
        ...RECOMMENDED_RULES,
        "tags-count": { level: "error", max: 10, min: 5 },
        "tags-kebab-case": "error",
        "tags-required": "error",
      },
      value: "recommended-tags",
    },
    {
      description: "overrides on top of the recommended preset",
      expected: Object.fromEntries(
        Object.entries({
          ...RECOMMENDED_RULES,
          "key-order": { level: "warn", order: ["title"] },
          "tags-sorted": "warn",
        }).filter(([name]) => name !== "tags-layout")
      ),
      value: {
        extends: "recommended",
        "key-order": ["warn", { order: ["title"] }],
        "tags-layout": "off",
        "tags-sorted": "warn",
      },
    },
    {
      description: "a level alone over a preset rule with options",
      expected: {
        ...RECOMMENDED_RULES,
        "tags-layout": { layout: "block", level: "warn" },
      },
      value: { extends: "recommended", "tags-layout": "warn" },
    },
  ])("reads $description", ({ expected, value }) => {
    // When/Then - the rules turned on
    expect(readHouseRules({ source: "package.json", value })).toStrictEqual({
      isOk: true,
      rules: expected,
    });
  });

  test.each([
    {
      description: "a value that isn't an object",
      reason:
        '`okf.rules` in package.json must be "recommended" or "recommended-tags", or an object of rule levels.',
      value: ["wikilink"],
    },
    {
      description: "an unknown rule",
      reason:
        "`okf.rules` in package.json: there's no house rule \"tag-case\"; they're index-entry-missing, index-entry-order, index-entry-stale, issue-links, key-order, link-definitions-sorted, source-uncited, sources-sorted, tags-count, tags-kebab-case, tags-layout, tags-required, tags-sorted, tags-vocabulary, text-quoted, trust-quoted, unsigned-not-draft, wikilink.",
      value: { "tag-case": "warn" },
    },
    {
      description: "an unknown level",
      reason:
        '`okf.rules` in package.json: "wikilink" must be "off", "warn", "error", or [level, { options }].',
      value: { wikilink: "warning" },
    },
    {
      description: "an empty list",
      reason:
        '`okf.rules` in package.json: "wikilink" must be "off", "warn", "error", or [level, { options }].',
      value: { wikilink: [] },
    },
    {
      description: "options that aren't an object",
      reason:
        '`okf.rules` in package.json: "tags-layout" must be "off", "warn", "error", or [level, { options }].',
      value: { "tags-layout": ["warn", "block"] },
    },
    {
      description: "a third item",
      reason:
        '`okf.rules` in package.json: "tags-layout" must be "off", "warn", "error", or [level, { options }].',
      value: { "tags-layout": ["warn", {}, {}] },
    },
    {
      description: "options on a rule that takes none",
      reason:
        '`okf.rules` in package.json: "wikilink" takes no options, not "strict".',
      value: { wikilink: ["warn", { strict: true }] },
    },
    {
      description: "an option a rule doesn't take",
      reason:
        '`okf.rules` in package.json: "tags-count" takes only max, min, not "least".',
      value: { "tags-count": ["warn", { least: 2 }] },
    },
    {
      description: "a min past the max",
      reason:
        '`okf.rules` in package.json: "tags-count" takes a whole-number min and max, min no more than max.',
      value: { "tags-count": ["warn", { max: 2, min: 3 }] },
    },
    {
      description: "a min that isn't a count",
      reason:
        '`okf.rules` in package.json: "tags-count" takes a whole-number min and max, min no more than max.',
      value: { "tags-count": ["warn", { min: 1.5 }] },
    },
    {
      description: "a max that isn't a count",
      reason:
        '`okf.rules` in package.json: "tags-count" takes a whole-number min and max, min no more than max.',
      value: { "tags-count": ["warn", { max: "10" }] },
    },
    {
      description: "an unknown layout",
      reason:
        '`okf.rules` in package.json: "tags-layout" takes a layout of any, block, flow.',
      value: { "tags-layout": ["warn", { layout: "inline" }] },
    },
    {
      description: "a key order with no keys",
      reason:
        '`okf.rules` in package.json: "key-order" needs its keys, each once, as [level, { "order": [...] }].',
      value: { "key-order": "warn" },
    },
    {
      description: "an empty key order",
      reason:
        '`okf.rules` in package.json: "key-order" needs its keys, each once, as [level, { "order": [...] }].',
      value: { "key-order": ["warn", { order: [] }] },
    },
    {
      description: "a key order that isn't text",
      reason:
        '`okf.rules` in package.json: "key-order" needs its keys, each once, as [level, { "order": [...] }].',
      value: { "key-order": ["warn", { order: [1] }] },
    },
    {
      description: "a key order naming a key twice",
      reason:
        '`okf.rules` in package.json: "key-order" needs its keys, each once, as [level, { "order": [...] }].',
      value: { "key-order": ["warn", { order: ["type", "type"] }] },
    },
    {
      description: "issue-links with no url",
      reason: ISSUE_LINKS_REASON,
      value: { "issue-links": "warn" },
    },
    {
      description: "an issue url that isn't text",
      reason: ISSUE_LINKS_REASON,
      value: { "issue-links": ["warn", { url: 1 }] },
    },
    {
      description: "an issue url with no scheme",
      reason: ISSUE_LINKS_REASON,
      value: { "issue-links": ["warn", { url: "github.com/o/r/issues/" }] },
    },
    {
      description: "an issue url not ending in a slash",
      reason: ISSUE_LINKS_REASON,
      value: {
        "issue-links": ["warn", { url: "https://github.com/o/r/issues" }],
      },
    },
    {
      description: "a vocabulary with no tags",
      reason:
        '`okf.rules` in package.json: "tags-vocabulary" needs its tags, as [level, { "tags": [...] }].',
      value: { "tags-vocabulary": "warn" },
    },
    {
      description: "an empty vocabulary",
      reason:
        '`okf.rules` in package.json: "tags-vocabulary" needs its tags, as [level, { "tags": [...] }].',
      value: { "tags-vocabulary": ["warn", { tags: [] }] },
    },
    {
      description: "a vocabulary that isn't text",
      reason:
        '`okf.rules` in package.json: "tags-vocabulary" needs its tags, as [level, { "tags": [...] }].',
      value: { "tags-vocabulary": ["warn", { tags: [1] }] },
    },
    {
      description: "an extends that isn't text",
      reason:
        '`okf.rules` in package.json must name a preset in "extends", such as "recommended".',
      value: { extends: 1 },
    },
    {
      description: "a preset that doesn't exist",
      reason:
        '`okf.rules` in package.json names no preset "strict"; use "recommended" or "recommended-tags".',
      value: "strict",
    },
    {
      description: "a bad override on top of a preset",
      reason:
        '`okf.rules` in package.json: "tags-sorted" must be "off", "warn", "error", or [level, { options }].',
      value: { extends: "recommended", "tags-sorted": "warning" },
    },
  ])("refuses $description", ({ reason, value }) => {
    // When/Then - refused, naming the rule
    expect(readHouseRules({ source: "package.json", value })).toStrictEqual({
      isOk: false,
      reason,
    });
  });
});

describe("HOUSE_RULE_NAMES", () => {
  test("names every rule HouseRules takes, and no other", () => {
    // Given/When/Then - the tuple and the type's keys are the same names
    expectTypeOf<keyof HouseRules>().toEqualTypeOf<HouseRuleName>();
  });
});
