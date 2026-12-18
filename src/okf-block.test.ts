import { describe, expect, test } from "vitest";

import {
  inConfigFile,
  inPackageJson,
  NO_CONFIG_FILES,
} from "#test/config-files";

import {
  chooseConfigFile,
  type ConfigFiles,
  describeSetting,
  describeSettings,
  readOkfBlock,
} from "./okf-block.ts";

/** Both files, each with this text. */
function inBoth(params: {
  /** `okf.config.json`'s text. @example `"{}"` */
  configText: string;

  /** `package.json`'s text. @example `"{}"` */
  packageText: string;
}): ConfigFiles {
  const { configText, packageText } = params;

  return {
    configFile: { kind: "text", text: configText },
    packageJson: { kind: "text", text: packageText },
  };
}

describe("readOkfBlock", () => {
  test.each([
    {
      description: "neither file",
      expected: { block: undefined, source: undefined, text: undefined },
      files: NO_CONFIG_FILES,
    },
    {
      description: "a package.json with no okf key",
      expected: { block: undefined, source: undefined, text: undefined },
      files: inPackageJson('{ "name": "x" }'),
    },
    {
      description: "a package.json that isn't an object",
      expected: { block: undefined, source: undefined, text: undefined },
      files: inPackageJson("[]"),
    },
    {
      description: "the okf key of package.json",
      expected: {
        block: { bundles: ["docs"] },
        source: "package.json",
        text: '{ "okf": { "bundles": ["docs"] } }',
      },
      files: inPackageJson('{ "okf": { "bundles": ["docs"] } }'),
    },
    {
      description: "okf.config.json, without its $schema",
      expected: {
        block: { bundles: ["docs"] },
        source: "okf.config.json",
        text: '{\n  "$schema": "https://example.com/s.json",\n  // c\n  "bundles": ["docs"],\n}',
      },
      files: inConfigFile(
        '{\n  "$schema": "https://example.com/s.json",\n  // c\n  "bundles": ["docs"],\n}'
      ),
    },
    {
      description: "okf.config.json beside a package.json with no okf key",
      expected: { block: {}, source: "okf.config.json", text: "{}" },
      files: inBoth({ configText: "{}", packageText: '{ "name": "x" }' }),
    },
  ])("reads $description", ({ expected, files }) => {
    // When/Then - the settings and their file
    expect(readOkfBlock(files)).toStrictEqual({ isOk: true, value: expected });
  });

  /** The reason both files give. */
  const both =
    "Both okf.config.json and the `okf` key of package.json hold okf settings; keep one.";

  test.each([
    {
      description: "settings in both files",
      files: inBoth({ configText: "{}", packageText: '{ "okf": {} }' }),
      reason: both,
    },
    {
      description: "an okf key of null beside okf.config.json",
      files: inBoth({ configText: "{}", packageText: '{ "okf": null }' }),
      reason: both,
    },
    {
      description: "an okf.config.json that can't be read",
      files: {
        configFile: { kind: "unreadable", reason: "isn't a file" },
        packageJson: { kind: "text", text: "{" },
      } satisfies ConfigFiles,
      reason: "okf.config.json isn't a file.",
    },
    {
      description: "a package.json that can't be read",
      files: {
        configFile: { kind: "text", text: "{}" },
        packageJson: { kind: "unreadable", reason: "can't be read: EACCES" },
      } satisfies ConfigFiles,
      reason: "package.json can't be read: EACCES.",
    },
    {
      description: "a package.json that isn't JSON",
      files: inPackageJson("{"),
      reason: expect.stringMatching(
        /^package\.json isn't valid JSON: /u
      ) as unknown,
    },
    {
      description: "an okf key that isn't an object",
      files: inPackageJson('{ "okf": [] }'),
      reason: "`okf` in package.json must be an object.",
    },
    {
      description: "an okf.config.json that isn't JSON with comments",
      files: inConfigFile("{ /* x"),
      reason:
        "okf.config.json isn't valid JSON with comments: a comment at offset 2 never ends",
    },
    {
      description: "an okf.config.json that isn't an object",
      files: inConfigFile("[]"),
      reason: "okf.config.json must hold a JSON object.",
    },
    {
      description: "an empty okf.config.json",
      files: inConfigFile(""),
      reason: "okf.config.json must hold a JSON object.",
    },
    {
      description: "an okf.config.json of a byte order mark and comments",
      files: inConfigFile("\u{FEFF}// later\n/* x */\n"),
      reason: "okf.config.json must hold a JSON object.",
    },
  ])("refuses $description", ({ files, reason }) => {
    // When/Then - why
    expect(readOkfBlock(files)).toStrictEqual({ isOk: false, reason });
  });
});

describe("chooseConfigFile", () => {
  test.each([
    {
      description: "the file the settings came from",
      expected: "okf.config.json",
      files: inBoth({ configText: "{}", packageText: "{}" }),
      source: "okf.config.json" as const,
    },
    {
      description: "package.json, with no settings yet",
      expected: "package.json",
      files: inPackageJson("{}"),
      source: undefined,
    },
    {
      description: "okf.config.json, with no package.json",
      expected: "okf.config.json",
      files: NO_CONFIG_FILES,
      source: undefined,
    },
  ])("picks $description", ({ expected, files, source }) => {
    // When/Then - the file
    expect(chooseConfigFile({ files, source })).toBe(expected);
  });
});

describe("describeSettings", () => {
  test.each([
    {
      expected: "`bundles` in okf.config.json",
      source: "okf.config.json" as const,
    },
    {
      expected: "`okf.bundles` in package.json",
      source: "package.json" as const,
    },
    {
      expected:
        "`bundles` in okf.config.json, or `okf.bundles` in package.json",
      source: undefined,
    },
  ])("names one setting from $source", ({ expected, source }) => {
    // When/Then - as the file spells it
    expect(describeSetting({ key: "bundles", source })).toBe(expected);
  });

  test("names each file by its path under a repo root", () => {
    // When/Then - both paths
    expect(
      describeSetting({ key: "bundles", repoRoot: "/repo", source: undefined })
    ).toBe(
      "`bundles` in /repo/okf.config.json, or `okf.bundles` in /repo/package.json"
    );
  });

  test.each([
    {
      expected: "`okf.verifiedBy` and `okf.signers` in package.json",
      join: "and" as const,
    },
    {
      expected: "`okf.verifiedBy` or `okf.signers` in package.json",
      join: "or" as const,
    },
  ])("joins settings with $join", ({ expected, join }) => {
    // When/Then - the list
    expect(
      describeSettings({
        join,
        keys: ["verifiedBy", "signers"],
        source: "package.json",
      })
    ).toBe(expected);
  });
});
