import { describe, expect, test } from "vitest";

import {
  inConfigFile,
  inPackageJson,
  NO_CONFIG_FILES,
} from "#test/config-files";

import {
  describeNoBundles,
  readOkfConfig,
  readSkippedParts,
  resolveSettings,
} from "./config.ts";

/** The config read when nothing is configured: no rules, every other unset. */
const EMPTY = {
  bundles: undefined,
  displayNames: undefined,
  drafts: undefined,
  exclude: undefined,
  rules: {},
  source: undefined,
  style: undefined,
  verifiedBy: undefined,
};

/** The repo root the settings are resolved against. */
const REPO_ROOT = "/repo";

describe("readOkfConfig", () => {
  test.each([
    { description: "no config file", files: NO_CONFIG_FILES },
    {
      description: "a package.json without an okf block",
      files: inPackageJson('{"name":"x"}'),
    },
    {
      description: "a package.json that isn't an object",
      files: inPackageJson("[]"),
    },
  ])("reads $description as an empty config", ({ files }) => {
    // When/Then - nothing configured
    expect(readOkfConfig(files)).toStrictEqual({
      block: {},
      config: EMPTY,
      isOk: true,
    });
  });

  test("reads the bundles, the drafts policy, the exclusions, the house rules, the style, and the actor, checking the signers", () => {
    // Given - a full okf block, the signers beside the rest
    const config = {
      bundles: ["docs/decisions"],
      drafts: "block",
      exclude: ["docs/decisions/README.md"],
      rules: { "tags-sorted": "error" },
      style: "block",
      verifiedBy: "human:jjloneman",
    };
    const okf = { ...config, signers: { jjloneman: "human:jjloneman" } };

    // When/Then - every key but the signers, which only okf sign-off reads,
    // with the block as the file holds it
    expect(readOkfConfig(inPackageJson(JSON.stringify({ okf })))).toStrictEqual(
      {
        block: okf,
        config: { ...config, displayNames: undefined, source: "package.json" },
        isOk: true,
      }
    );
  });

  test("reads okf.config.json with comments, without its $schema", () => {
    // Given - the config file, commented, naming its schema
    const files = inConfigFile(
      [
        "{",
        '  "$schema": "https://example.com/schema.json",',
        "  // Where the decisions live.",
        '  "bundles": ["docs/decisions"],',
        "}",
      ].join("\n")
    );

    // When/Then - the settings, from the config file
    expect(readOkfConfig(files)).toStrictEqual({
      block: { bundles: ["docs/decisions"] },
      config: {
        ...EMPTY,
        bundles: ["docs/decisions"],
        source: "okf.config.json",
      },
      isOk: true,
    });
  });

  test("reads the display names composed", () => {
    // Given - a name typed with a combining accent, and one already composed
    const text = JSON.stringify({
      okf: {
        displayNames: {
          "human:ada": "Ada Lovelace",
          "human:jose": "Jose\u{301}",
          "human:nobody": null,
        },
      },
    });

    // When/Then - the names are composed, and a null is kept
    expect(readOkfConfig(inPackageJson(text))).toMatchObject({
      config: {
        displayNames: {
          "human:ada": "Ada Lovelace",
          "human:jose": "Jos\u{E9}",
          "human:nobody": null,
        },
      },
      isOk: true,
    });
  });

  test.each([
    { description: "a list", displayNames: ["Ada Lovelace"] },
    {
      description: "a blank name",
      displayNames: { "human:ada": "  " },
    },
    {
      description: "a key that isn't an actor",
      displayNames: { ada: "Ada Lovelace" },
    },
  ])("refuses display names that are $description", ({ displayNames }) => {
    // Given - a map the check refuses
    const text = JSON.stringify({ okf: { displayNames } });

    // When/Then - refused, naming the key
    expect(readOkfConfig(inPackageJson(text))).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("okf.displayNames") as string,
    });
  });

  test("refuses house rules it can't read", () => {
    // Given - a rule name nothing defines
    const text = JSON.stringify({ okf: { rules: { "tag-case": "warn" } } });

    // When/Then - refused, naming the rule
    expect(readOkfConfig(inPackageJson(text))).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining('no house rule "tag-case"') as string,
    });
  });

  test("accepts an extglob that starts with `!(`", () => {
    // Given - a negated extglob, which picomatch reads as a pattern
    const text = JSON.stringify({ okf: { exclude: ["!(docs)/**"] } });

    // When/Then - read as written
    expect(readOkfConfig(inPackageJson(text))).toMatchObject({
      config: { exclude: ["!(docs)/**"] },
      isOk: true,
    });
  });

  test.each([
    {
      description: "invalid JSON",
      reason: expect.stringMatching(
        /^package\.json isn't valid JSON: /u
      ) as unknown,
      text: "{",
    },
    {
      description: "an okf block that isn't an object",
      reason: "`okf` in package.json must be an object.",
      text: '{"okf":["docs"]}',
    },
    {
      description: "bundles that aren't a list",
      reason: "`okf.bundles` in package.json must be a list of directories.",
      text: '{"okf":{"bundles":"docs"}}',
    },
    {
      description: "a bundle that's an empty string",
      reason: "`okf.bundles` in package.json must be a list of directories.",
      text: '{"okf":{"bundles":[""]}}',
    },
    {
      description: "exclusions that aren't a list",
      reason: "`okf.exclude` in package.json must be a list of globs.",
      text: '{"okf":{"exclude":"docs/drafts"}}',
    },
    {
      description: "an exclusion that's an empty string",
      reason: "`okf.exclude` in package.json must be a list of globs.",
      text: '{"okf":{"exclude":[""]}}',
    },
    ...["!docs/decisions/README.md", "/docs/drafts", "docs/drafts/"].map(
      (glob) => ({
        description: `the gitignore-style exclusion ${glob}`,
        reason: `The glob "${glob}" in \`okf.exclude\` in package.json can't start with \`!\` or \`/\`, or end with \`/\`; globs are relative to the repo root, and a folder's name excludes all of it.`,
        text: JSON.stringify({ okf: { exclude: [glob] } }),
      })
    ),
    ...["Block", "", 1].map((style) => ({
      description: `the style ${JSON.stringify(style)}`,
      reason:
        "`okf.style` in package.json must be one of block, inline, match.",
      text: JSON.stringify({ okf: { style } }),
    })),
    ...["Block", "notice", true].map((drafts) => ({
      description: `the drafts policy ${JSON.stringify(drafts)}`,
      reason: "`okf.drafts` in package.json must be one of allow, block, warn.",
      text: JSON.stringify({ okf: { drafts } }),
    })),
    ...["skills", ["skills", "bogus"], ["Skills"], [3], null].map((skip) => ({
      description: `the skipped parts ${JSON.stringify(skip)}`,
      reason:
        "`okf.skip` in package.json must be a list of the parts okf init leaves out, each one of agent-block, merge-driver, skills.",
      text: JSON.stringify({ okf: { skip } }),
    })),
    ...[
      { signers: ["human:jjloneman"], what: "a list" },
      { signers: { jjloneman: "jjloneman" }, what: "an actor that isn't one" },
      { signers: { "-jj": "human:jjloneman" }, what: "a login that isn't one" },
      {
        signers: { "j--j": "human:jjloneman" },
        what: "a login with a double hyphen",
      },
      { signers: { jjloneman: 1 }, what: "an actor that isn't a string" },
      {
        signers: { JJ: "human:jj", jj: "human:jj" },
        what: "two logins the same but for case",
      },
    ].map(({ signers, what }) => ({
      description: `signers as ${what}`,
      reason:
        '`okf.signers` in package.json must map each GitHub login, no two the same but for case, to the actor it signs as, such as `{ "jjloneman": "human:jjloneman" }`.',
      text: JSON.stringify({ okf: { signers } }),
    })),
    {
      description: "an actor that isn't a string",
      reason: "`okf.verifiedBy` in package.json must be a string.",
      text: '{"okf":{"verifiedBy":1}}',
    },
  ])("rejects $description", ({ reason, text }) => {
    // When/Then - why it can't be read
    expect(readOkfConfig(inPackageJson(text))).toStrictEqual({
      isOk: false,
      reason,
    });
  });

  test.each([
    {
      description: "bundles that aren't a list",
      reason: "`bundles` in okf.config.json must be a list of directories.",
      text: '{"bundles":"docs"}',
    },
    {
      description: "a gitignore-style exclusion",
      reason: expect.stringMatching(
        /^The glob "\/docs" in `exclude` in okf\.config\.json can't start/u
      ) as unknown,
      text: '{"exclude":["/docs"]}',
    },
    {
      description: "signers that aren't a map",
      reason: expect.stringMatching(
        /^`signers` in okf\.config\.json must map each GitHub login/u
      ) as unknown,
      text: '{"signers":[]}',
    },
    {
      description: "a house rule nothing defines",
      reason: expect.stringContaining("`rules` in okf.config.json") as unknown,
      text: '{"rules":{"tag-case":"warn"}}',
    },
  ])(
    "names the setting as okf.config.json spells it, for $description",
    ({ reason, text }) => {
      // When/Then - the setting's own name, in the config file
      expect(readOkfConfig(inConfigFile(text))).toStrictEqual({
        isOk: false,
        reason,
      });
    }
  );
});

describe("readSkippedParts", () => {
  test.each([
    { description: "no package.json", files: NO_CONFIG_FILES, parts: [] },
    { description: "no list", files: inPackageJson('{"okf":{}}'), parts: [] },
    {
      description: "an empty list",
      files: inPackageJson('{"okf":{"skip":[]}}'),
      parts: [],
    },
    {
      description: "a list beside a key this version can't read",
      files: inPackageJson(
        '{"okf":{"style":1,"skip":["skills","agent-block","skills"]}}'
      ),
      parts: ["agent-block", "skills"],
    },
    {
      description: "a list in okf.config.json",
      files: inConfigFile('{"skip":["skills"]}'),
      parts: ["skills"],
    },
  ])("reads $description, sorted", ({ files, parts }) => {
    // When/Then - the parts, each once
    expect(readSkippedParts(files)).toStrictEqual({
      isOk: true,
      value: parts,
    });
  });

  test.each([
    { description: "a package.json that isn't JSON", text: "{" },
    { description: "an unknown part", text: '{"okf":{"skip":["bogus"]}}' },
    { description: "a null list", text: '{"okf":{"skip":null}}' },
  ])("says why it can't read $description", ({ text }) => {
    // When/Then - the same reason readOkfConfig gives
    const read = readSkippedParts(inPackageJson(text));

    expect(read.isOk).toBe(false);
    expect(read).toStrictEqual(readOkfConfig(inPackageJson(text)));
  });
});

describe("describeNoBundles", () => {
  test.each([
    {
      description: "package.json",
      expected:
        "No bundles: pass --bundle <dir>, or set `okf.bundles` in /repo/package.json.",
      source: "package.json" as const,
    },
    {
      description: "okf.config.json",
      expected:
        "No bundles: pass --bundle <dir>, or set `bundles` in /repo/okf.config.json.",
      source: "okf.config.json" as const,
    },
    {
      description: "neither file",
      expected:
        "No bundles: pass --bundle <dir>, or set `bundles` in /repo/okf.config.json, or `okf.bundles` in /repo/package.json.",
      source: undefined,
    },
  ])("names the setting in $description", ({ expected, source }) => {
    // When/Then - the setting, where the repo keeps it
    expect(describeNoBundles({ repoRoot: REPO_ROOT, source })).toBe(expected);
  });

  test("names each key of the config that isn't a setting, given the files", () => {
    // Given - a config whose `bundles` is misspelled
    const files = inConfigFile('{ "bundle": ["docs"] }');

    // When/Then - the refusal, then the key and the setting it's close to
    expect(
      describeNoBundles({
        files,
        repoRoot: REPO_ROOT,
        source: "okf.config.json",
      })
    ).toBe(
      'No bundles: pass --bundle <dir>, or set `bundles` in /repo/okf.config.json. "bundle" isn\'t an okf setting, so okf-tools ignores it. The closest setting is `bundles`.'
    );
  });
});

describe("resolveSettings", () => {
  const configured = {
    bundles: ["docs/decisions"],
    displayNames: undefined,
    drafts: undefined,
    exclude: undefined,
    rules: {},
    source: "package.json" as const,
    style: undefined,
    verifiedBy: "human:jjloneman",
  };

  test("takes the config's bundles from the repo root", () => {
    // When - resolving with no flags
    const result = resolveSettings({
      config: configured,
      cwd: "/repo/docs",
      options: { bundles: [], by: undefined },
      repoRoot: REPO_ROOT,
    });

    // Then - the config's values, the bundle resolved from the root
    expect(result).toStrictEqual({
      isOk: true,
      settings: {
        bundleDirs: ["/repo/docs/decisions"],
        displayName: undefined,
        excludeGlobs: [],
        shouldAskDisplayName: true,
        style: "match",
        verifiedBy: "human:jjloneman",
      },
    });
  });

  test("composes an accent --by types as two characters", () => {
    // When - resolving a --by whose accent is decomposed
    const result = resolveSettings({
      config: configured,
      cwd: "/repo/docs",
      options: { bundles: [], by: `human:Jose${String.fromCodePoint(0x3_01)}` },
      repoRoot: REPO_ROOT,
    });

    // Then - the signer composed, as a sign-off writes it
    expect(result).toMatchObject({
      isOk: true,
      settings: { verifiedBy: "human:Jos\u{E9}" },
    });
  });

  test("keeps the config's exclusions", () => {
    // When - resolving a config that excludes a folder
    const result = resolveSettings({
      config: { ...configured, exclude: ["docs/decisions/drafts"] },
      cwd: "/repo/docs",
      options: { bundles: ["references"], by: undefined },
      repoRoot: REPO_ROOT,
    });

    // Then - the exclusions as written, even beside --bundle
    expect(result).toStrictEqual({
      isOk: true,
      settings: {
        bundleDirs: ["/repo/docs/references"],
        displayName: undefined,
        excludeGlobs: ["docs/decisions/drafts"],
        shouldAskDisplayName: true,
        style: "match",
        verifiedBy: "human:jjloneman",
      },
    });
  });

  test("takes the config's style", () => {
    // When - resolving a config that names a style
    const result = resolveSettings({
      config: { ...configured, style: "inline" },
      cwd: REPO_ROOT,
      options: { bundles: [], by: undefined },
      repoRoot: REPO_ROOT,
    });

    // Then - that style
    expect(result).toMatchObject({ settings: { style: "inline" } });
  });

  test.each([
    {
      by: undefined,
      description: "the signer maps to null",
      displayNames: { "human:jjloneman": null },
      source: "package.json" as const,
    },
    {
      by: "human:José",
      description: "--by types the signer decomposed",
      displayNames: { "human:José": "José" },
      source: "package.json" as const,
    },
    {
      by: undefined,
      description: "there's no config to save to",
      displayNames: undefined,
      source: undefined,
    },
    {
      by: "human:ana-lima (Ana Lima)",
      description: "the signer is written with a name after them",
      displayNames: undefined,
      source: "package.json" as const,
    },
  ])(
    "asks for no display name when $description",
    ({ by, displayNames, source }) => {
      // When - resolving that config
      const result = resolveSettings({
        config: { ...configured, displayNames, source },
        cwd: REPO_ROOT,
        options: { bundles: [], by },
        repoRoot: REPO_ROOT,
      });

      // Then - no question
      expect(result).toMatchObject({
        settings: { shouldAskDisplayName: false },
      });
    }
  );

  test("lets the flags replace the config, bundles from the cwd", () => {
    // When - resolving with both flags
    const result = resolveSettings({
      config: configured,
      cwd: "/repo/docs",
      options: { bundles: ["references"], by: "claude-code/2.1.316" },
      repoRoot: REPO_ROOT,
    });

    // Then - the flags' values, the bundle resolved from the cwd
    expect(result).toStrictEqual({
      isOk: true,
      settings: {
        bundleDirs: ["/repo/docs/references"],
        displayName: undefined,
        excludeGlobs: [],
        shouldAskDisplayName: true,
        style: "match",
        verifiedBy: "claude-code/2.1.316",
      },
    });
  });

  test.each([
    {
      by: "human:jjloneman",
      config: { ...EMPTY, source: "package.json" as const },
      description: "no bundles anywhere",
      reason:
        "No bundles: pass --bundle <dir>, or set `okf.bundles` in /repo/package.json.",
    },
    {
      by: undefined,
      config: { ...EMPTY, bundles: ["docs"], source: "package.json" as const },
      description: "no actor anywhere",
      reason:
        "No one to sign as: pass --by <actor>, or set `okf.verifiedBy` in /repo/package.json.",
    },
    {
      by: undefined,
      config: {
        ...EMPTY,
        bundles: ["docs"],
        source: "okf.config.json" as const,
      },
      description: "no actor in okf.config.json",
      reason:
        "No one to sign as: pass --by <actor>, or set `verifiedBy` in /repo/okf.config.json.",
    },
    {
      by: "jj loneman",
      config: { ...EMPTY, bundles: ["docs"] },
      description: "an actor with neither a colon nor a slash",
      reason:
        '"jj loneman" isn\'t an actor a record can hold, such as human:jjloneman.',
    },
    ...[
      "*bot",
      "&anchor",
      "!tag",
      "@at",
      "human:",
      "-dash",
      "true",
      "null",
      "123",
      "2026-01-01",
      "12:30",
    ].map((by) => ({
      by,
      config: { ...EMPTY, bundles: ["docs"] },
      description: `the YAML-special actor ${by}`,
      reason: `"${by}" isn't an actor a record can hold, such as human:jjloneman.`,
    })),
  ])("rejects $description", ({ by, config, reason }) => {
    // When/Then - why there are no settings
    expect(
      resolveSettings({
        config,
        cwd: REPO_ROOT,
        options: { bundles: [], by },
        repoRoot: REPO_ROOT,
      })
    ).toStrictEqual({ isOk: false, reason });
  });
});
