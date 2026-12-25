import { describe, expect, test } from "vitest";

import {
  inConfigFile,
  inPackageJson,
  NO_CONFIG_FILES,
} from "#test/config-files";

import { readOkfBlock } from "./okf-block.ts";
import { OKF_SETTINGS } from "./okf-settings.ts";
import {
  describeUnknownSetting,
  describeUnknownSettings,
  findClosestSetting,
  findUnknownSettings,
  listConfigFindings,
} from "./unknown-settings.ts";

describe("findClosestSetting", () => {
  test.each([
    {
      description: "a wrong last letter",
      expected: "rules",
      key: "rulez",
    },
    {
      description: "another case alone",
      expected: "verifiedBy",
      key: "verifiedby",
    },
    {
      description: "a missing plural",
      expected: "bundles",
      key: "bundle",
    },
    {
      description: "a separator in a long name",
      expected: "verifiedBy",
      key: "verified_by",
    },
    {
      description: "two edits in a long name",
      expected: "displayNames",
      key: "displaynamez_",
    },
    {
      description: "its opposite, two edits from a short name",
      expected: undefined,
      key: "include",
    },
    {
      description: "another word two edits away",
      expected: undefined,
      key: "type",
    },
    {
      description: "a word far from every setting",
      expected: undefined,
      key: "foo",
    },
    {
      description: "an empty key",
      expected: undefined,
      key: "",
    },
    {
      description: "a key far longer than any setting",
      expected: undefined,
      key: "rules".repeat(40),
    },
  ])("names $expected for $description", ({ expected, key }) => {
    // When/Then - the closest setting, or none
    expect(findClosestSetting(key)).toBe(expected);
  });

  test("names a setting one letter longer than the key", () => {
    // When/Then - `style`, the one setting within reach
    expect(findClosestSetting("styl")).toBe("style");
  });
});

describe("findUnknownSettings", () => {
  test("finds each key that isn't a setting, with its line, in okf.config.json", () => {
    // Given - a config with comments, a trailing comma and two stray keys
    const files = inConfigFile(
      [
        "{",
        "  // The editor's key",
        '  "$schema": "s",',
        '  "bundles": ["docs"],',
        '  "rulez": "recommended", /* misspelled */',
        '  "verifiedby": "human:o",',
        "}",
      ].join("\n")
    );

    // When - finding them
    const found = findUnknownSettings(files);

    // Then - both keys, on their lines, and no `$schema`
    expect(found).toStrictEqual([
      { closest: "rules", key: "rulez", line: 5, source: "okf.config.json" },
      {
        closest: "verifiedBy",
        key: "verifiedby",
        line: 6,
        source: "okf.config.json",
      },
    ]);
  });

  test("finds them under package.json's okf key alone, $schema included", () => {
    // Given - the same names outside the okf key and inside a setting
    const files = inPackageJson(
      [
        "{",
        '  "rulez": 1,',
        '  "config": { "rulez": 2 },',
        '  "okf": {',
        '    "$schema": "s",',
        '    "bundles": ["docs"],',
        '    "displayNames": { "rulez": "R" },',
        '    "rulez": "recommended"',
        "  },",
        '  "name": "fabricated"',
        "}",
      ].join("\n")
    );

    // When - finding them
    const found = findUnknownSettings(files);

    // Then - the okf key's own two, and nothing nested or beside it
    expect(found).toStrictEqual([
      { closest: undefined, key: "$schema", line: 5, source: "package.json" },
      { closest: "rules", key: "rulez", line: 8, source: "package.json" },
    ]);
  });

  test("reads the last okf key of a package.json that gives it twice", () => {
    // Given - two okf keys, of which JSON keeps the second
    const files = inPackageJson(
      '{\n  "okf": { "first": 1 },\n  "okf": { "second": 2 }\n}'
    );

    // When/Then - the second one's key alone
    expect(findUnknownSettings(files)).toStrictEqual([
      { closest: undefined, key: "second", line: 3, source: "package.json" },
    ]);
  });

  test("reads an escaped key as the reader does, and a key given twice once", () => {
    // Given - `bundles` and `$schema` escaped, and a stray key twice
    const files = inConfigFile(
      [
        "{",
        String.raw`  "bundl\u0065s": ["docs"],`,
        String.raw`  "\u0024schema": "s",`,
        '  "extra": 1,',
        '  "extra": 2',
        "}",
      ].join("\r\n")
    );

    // When/Then - the stray key, at its first line, under CRLF too
    expect(findUnknownSettings(files)).toStrictEqual([
      { closest: undefined, key: "extra", line: 4, source: "okf.config.json" },
    ]);
  });

  test("counts a lone carriage return as a line's end", () => {
    // Given - a config whose lines end with a carriage return alone
    const files = inConfigFile('{\r  "bundles": ["docs"],\r  "extra": 1\r}\r');

    // When/Then - the key on the third line
    expect(findUnknownSettings(files)).toStrictEqual([
      { closest: undefined, key: "extra", line: 3, source: "okf.config.json" },
    ]);
  });

  test("counts lines from the first in a file that opens with a byte order mark", () => {
    // Given - a byte order mark before the object
    const files = inConfigFile('\u{FEFF}{\n  "__proto__": 1\n}');

    // When/Then - the key on line 2, read as an own key
    expect(findUnknownSettings(files)).toStrictEqual([
      {
        closest: undefined,
        key: "__proto__",
        line: 2,
        source: "okf.config.json",
      },
    ]);
  });

  test.each([
    { description: "no config", files: NO_CONFIG_FILES },
    {
      description: "a package.json with no okf key",
      files: inPackageJson('{ "name": "fabricated" }'),
    },
    {
      description: "a config that can't be read",
      files: inConfigFile("{ nope"),
    },
    {
      description: "a config of settings alone",
      files: inConfigFile(
        JSON.stringify(
          Object.fromEntries(OKF_SETTINGS.map((key) => [key, null]))
        )
      ),
    },
  ])("finds nothing in $description", ({ files }) => {
    // When/Then - no key
    expect(findUnknownSettings(files)).toStrictEqual([]);
  });

  test.each([
    {
      description: "okf.config.json",
      wrap: (block: string) => inConfigFile(block),
    },
    {
      description: "package.json's okf key",
      wrap: (block: string) => inPackageJson(`{ "a": {}, "okf": ${block} }`),
    },
  ])("finds exactly the block's other keys in $description", ({ wrap }) => {
    // Given - settings, stray keys, nesting, escapes and odd names
    const block = String.raw`{
      "bundles": ["docs", { "deep": [{ "deeper": 1 }] }],
      "rules": { "extends": "recommended", "tags-sorted": ["warn", {}] },
      "constructor": 1, "toString": [], "": null, "a b": "c: d",
      "caf\u00e9": { "x": { "y": 1 } }, "verifiedBy": "human:o"
    }`;
    const files = wrap(block);
    const read = readOkfBlock(files);
    const known: ReadonlySet<string> = new Set(OKF_SETTINGS);

    // When - finding them
    const found = findUnknownSettings(files).map(({ key }) => key);

    // Then - what the reader holds beyond the settings, in its order
    expect(found).toStrictEqual(
      Object.keys(read.isOk ? (read.value.block ?? {}) : {}).filter(
        (key) => !known.has(key)
      )
    );

    expect(found).toHaveLength(5);
  });
});

describe("describeUnknownSetting", () => {
  test("names the key and the closest setting as okf.config.json spells them", () => {
    // When/Then - the key quoted, the setting bare
    expect(
      describeUnknownSetting({
        closest: "rules",
        key: "rulez",
        line: 1,
        source: "okf.config.json",
      })
    ).toBe(
      '"rulez" isn\'t an okf setting, so okf-tools ignores it. The closest setting is `rules`.'
    );
  });

  test("names them as package.json spells them, escaping what can't reach a terminal", () => {
    // When/Then - under the okf key, with its prefix, the control escaped
    expect(
      describeUnknownSetting({
        closest: "rules",
        key: "rules\u{9B}",
        line: 1,
        source: "package.json",
      })
    ).toBe(
      '"rules\\u009b" in the `okf` key isn\'t an okf setting, so okf-tools ignores it. The closest setting is `okf.rules`.'
    );
  });

  test("names no setting when none is close", () => {
    // When/Then - what it means, and no guess
    expect(
      describeUnknownSetting({
        closest: undefined,
        key: "",
        line: 1,
        source: "okf.config.json",
      })
    ).toBe('"" isn\'t an okf setting, so okf-tools ignores it.');
  });
});

describe("describeUnknownSettings", () => {
  test("says each key in a sentence of its own, after a space", () => {
    // Given - two stray keys, one close to a setting
    const files = inConfigFile('{ "rulez": 1, "foo": 2 }');

    // When/Then - both, ready to follow a refusal
    expect(describeUnknownSettings(files)).toBe(
      ' "rulez" isn\'t an okf setting, so okf-tools ignores it. The closest setting is `rules`. "foo" isn\'t an okf setting, so okf-tools ignores it.'
    );
  });

  test("says nothing for a config of settings alone", () => {
    // When/Then - no text to add
    expect(describeUnknownSettings(inConfigFile('{ "bundles": [] }'))).toBe("");
  });
});

describe("listConfigFindings", () => {
  test("words each key as a warning on its line of the file", () => {
    // Given - a stray key on the second line
    const files = inConfigFile('{\n  "foo": 1\n}');

    // When/Then - one C001 warning there
    expect(listConfigFindings(files)).toStrictEqual([
      {
        code: "C001",
        line: 2,
        message: '"foo" isn\'t an okf setting, so okf-tools ignores it.',
        path: "okf.config.json",
        rule: "unknown-setting",
        severity: "warning",
      },
    ]);
  });
});
