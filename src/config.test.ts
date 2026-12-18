import { describe, expect, test } from "vitest";

import {
  findSigner,
  listSigners,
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
  style: undefined,
  verifiedBy: undefined,
};

/** The repo root the settings are resolved against. */
const REPO_ROOT = "/repo";

describe("readOkfConfig", () => {
  test.each([
    { description: "no package.json", text: undefined },
    {
      description: "a package.json without an okf block",
      text: '{"name":"x"}',
    },
    { description: "a package.json that isn't an object", text: "[]" },
  ])("reads $description as an empty config", ({ text }) => {
    // When/Then - nothing configured
    expect(readOkfConfig(text)).toStrictEqual({ config: EMPTY, isOk: true });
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

    // When/Then - every key but the signers, which only okf sign-off reads
    expect(readOkfConfig(JSON.stringify({ okf }))).toStrictEqual({
      config: { ...config, displayNames: undefined },
      isOk: true,
    });
  });

  test("reads the display names composed", () => {
    // Given - a name typed with a combining accent, and one already composed
    const text = JSON.stringify({
      okf: {
        displayNames: {
          "human:ada": "Ada Lovelace",
          "human:jose": "José",
          "human:nobody": null,
        },
      },
    });

    // When/Then - the names are composed, and a null is kept
    expect(readOkfConfig(text)).toStrictEqual({
      config: {
        ...EMPTY,
        displayNames: {
          "human:ada": "Ada Lovelace",
          "human:jose": "José",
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
    expect(readOkfConfig(text)).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("okf.displayNames") as string,
    });
  });

  test("refuses house rules it can't read", () => {
    // Given - a rule name nothing defines
    const text = JSON.stringify({ okf: { rules: { "tag-case": "warn" } } });

    // When/Then - refused, naming the rule
    expect(readOkfConfig(text)).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining('no house rule "tag-case"') as string,
    });
  });

  test("accepts an extglob that starts with `!(`", () => {
    // Given - a negated extglob, which picomatch reads as a pattern
    const text = JSON.stringify({ okf: { exclude: ["!(docs)/**"] } });

    // When/Then - read as written
    expect(readOkfConfig(text)).toStrictEqual({
      config: {
        bundles: undefined,
        displayNames: undefined,
        drafts: undefined,
        exclude: ["!(docs)/**"],
        rules: {},
        style: undefined,
        verifiedBy: undefined,
      },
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
        reason: `\`okf.exclude\` glob "${glob}" can't start with \`!\` or \`/\`, or end with \`/\`; globs are relative to the repo root, and a folder's name excludes all of it.`,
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
    expect(readOkfConfig(text)).toStrictEqual({ isOk: false, reason });
  });
});

describe("readSkippedParts", () => {
  test.each([
    { description: "no package.json", parts: [], text: undefined },
    { description: "no list", parts: [], text: '{"okf":{}}' },
    { description: "an empty list", parts: [], text: '{"okf":{"skip":[]}}' },
    {
      description: "a list beside a key this version can't read",
      parts: ["agent-block", "skills"],
      text: '{"okf":{"style":1,"skip":["skills","agent-block","skills"]}}',
    },
  ])("reads $description, sorted", ({ parts, text }) => {
    // When/Then - the parts, each once
    expect(readSkippedParts(text)).toStrictEqual({ isOk: true, value: parts });
  });

  test.each([
    { description: "a package.json that isn't JSON", text: "{" },
    { description: "an unknown part", text: '{"okf":{"skip":["bogus"]}}' },
    { description: "a null list", text: '{"okf":{"skip":null}}' },
  ])("says why it can't read $description", ({ text }) => {
    // When/Then - the same reason readOkfConfig gives
    const read = readSkippedParts(text);

    expect(read.isOk).toBe(false);
    expect(read).toStrictEqual(readOkfConfig(text));
  });
});

describe("listSigners", () => {
  test.each([
    { description: "no package.json", logins: [], text: undefined },
    { description: "no signers", logins: [], text: '{"okf":{}}' },
    {
      description: "signers beside a key this version can't read",
      logins: ["ann", "jj"],
      text: '{"okf":{"style":1,"signers":{"jj":"human:jj","ann":"human:ann"}}}',
    },
  ])("lists $description, sorted", ({ logins, text }) => {
    // When/Then - the logins
    expect(listSigners(text)).toStrictEqual({ isOk: true, value: logins });
  });

  test.each([
    { description: "a package.json that isn't JSON", text: "{" },
    { description: "signers that aren't a map", text: '{"okf":{"signers":1}}' },
  ])("says why it can't read $description", ({ text }) => {
    // When/Then - a reason
    expect(listSigners(text)).toStrictEqual({
      isOk: false,
      reason: expect.any(String) as unknown,
    });
  });
});

describe("findSigner", () => {
  test.each([
    { description: "no package.json", text: undefined },
    { description: "a package.json that isn't an object", text: "[]" },
    { description: "no signers", text: '{"okf":{}}' },
    {
      description: "signers that don't list the login",
      text: '{"okf":{"signers":{"ann":"human:ann"}}}',
    },
  ])("finds no one in $description", ({ text }) => {
    // When/Then - nobody to sign as
    expect(findSigner({ login: "jj", packageJsonText: text })).toStrictEqual({
      isOk: true,
      value: undefined,
    });
  });

  test("finds an Enterprise Managed User's login", () => {
    // Given - a login with a shortcode
    const text = JSON.stringify({
      okf: { signers: { jdoe_acme: "human:jdoe" } },
    });

    // When/Then - the actor
    expect(
      findSigner({ login: "jdoe_acme", packageJsonText: text })
    ).toStrictEqual({ isOk: true, value: "human:jdoe" });
  });

  test("finds a login whatever its case, ignoring the rest of the block", () => {
    // Given - signers beside a key this version can't read
    const text = JSON.stringify({
      okf: { rules: { "tag-case": "warn" }, signers: { jj: "human:jj" } },
    });

    // When/Then - the actor
    expect(findSigner({ login: "JJ", packageJsonText: text })).toStrictEqual({
      isOk: true,
      value: "human:jj",
    });
  });
});

describe("findSigner's refusals", () => {
  test("refuses an okf block that isn't an object", () => {
    // When/Then - the same reason readOkfConfig gives
    expect(
      findSigner({ login: "jj", packageJsonText: '{"okf":1}' })
    ).toStrictEqual({
      isOk: false,
      reason: "`okf` in package.json must be an object.",
    });
  });
});

describe("resolveSettings", () => {
  const configured = {
    bundles: ["docs/decisions"],
    displayNames: undefined,
    drafts: undefined,
    exclude: undefined,
    rules: {},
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
      settings: { verifiedBy: "human:Jos\u00e9" },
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
        style: "match",
        verifiedBy: "claude-code/2.1.316",
      },
    });
  });

  test.each([
    {
      by: "human:jjloneman",
      config: EMPTY,
      description: "no bundles anywhere",
      reason:
        "No bundles: pass --bundle <dir>, or set `okf.bundles` in /repo/package.json.",
    },
    {
      by: undefined,
      config: {
        bundles: ["docs"],
        displayNames: undefined,
        drafts: undefined,
        exclude: undefined,
        rules: {},
        style: undefined,
        verifiedBy: undefined,
      },
      description: "no actor anywhere",
      reason:
        "No one to sign as: pass --by <actor>, or set `okf.verifiedBy` in /repo/package.json.",
    },
    {
      by: "jj loneman",
      config: {
        bundles: ["docs"],
        displayNames: undefined,
        drafts: undefined,
        exclude: undefined,
        rules: {},
        style: undefined,
        verifiedBy: undefined,
      },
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
      config: {
        bundles: ["docs"],
        displayNames: undefined,
        drafts: undefined,
        exclude: undefined,
        rules: {},
        style: undefined,
        verifiedBy: undefined,
      },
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
