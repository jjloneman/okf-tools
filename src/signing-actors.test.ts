import { describe, expect, test } from "vitest";

import {
  inConfigFile,
  inPackageJson,
  NO_CONFIG_FILES,
} from "#test/config-files";

import {
  findSigner,
  listSigners,
  listSigningActors,
} from "./signing-actors.ts";

describe("listSigningActors", () => {
  test.each([
    { actors: [], description: "no package.json", files: NO_CONFIG_FILES },
    { actors: [], description: "no one", files: inPackageJson('{"okf":{}}') },
    {
      actors: ["human:jj"],
      description: "okf.verifiedBy alone",
      files: inPackageJson('{"okf":{"verifiedBy":"human:jj"}}'),
    },
    {
      actors: ["human:jj", "human:ann"],
      description: "okf.verifiedBy, then each other signer once",
      files: inPackageJson(
        '{"okf":{"signers":{"ann":"human:ann","jj":"human:jj"},"verifiedBy":"human:jj"}}'
      ),
    },
    {
      actors: ["human:jj"],
      description: "verifiedBy in okf.config.json",
      files: inConfigFile('{"verifiedBy":"human:jj"}'),
    },
  ])("lists $description", ({ actors, files }) => {
    // When/Then - the actors
    expect(listSigningActors(files)).toStrictEqual({
      isOk: true,
      value: actors,
    });
  });

  test.each([
    { description: "a package.json that isn't JSON", text: "{" },
    { description: "signers that aren't a map", text: '{"okf":{"signers":1}}' },
    {
      description: "an okf.verifiedBy that isn't an actor",
      text: '{"okf":{"verifiedBy":"jj"}}',
    },
  ])("says why it can't read $description", ({ text }) => {
    // When/Then - a reason
    expect(listSigningActors(inPackageJson(text))).toStrictEqual({
      isOk: false,
      reason: expect.any(String) as unknown,
    });
  });
});

describe("listSigners", () => {
  test.each([
    { description: "no package.json", files: NO_CONFIG_FILES, logins: [] },
    {
      description: "no signers",
      files: inPackageJson('{"okf":{}}'),
      logins: [],
    },
    {
      description: "signers beside a key this version can't read",
      files: inPackageJson(
        '{"okf":{"style":1,"signers":{"jj":"human:jj","ann":"human:ann"}}}'
      ),
      logins: ["ann", "jj"],
    },
    {
      description: "signers in okf.config.json",
      files: inConfigFile('{"signers":{"jj":"human:jj"}}'),
      logins: ["jj"],
    },
  ])("lists $description, sorted", ({ files, logins }) => {
    // When/Then - the logins
    expect(listSigners(files)).toStrictEqual({ isOk: true, value: logins });
  });

  test.each([
    { description: "a package.json that isn't JSON", text: "{" },
    { description: "signers that aren't a map", text: '{"okf":{"signers":1}}' },
  ])("says why it can't read $description", ({ text }) => {
    // When/Then - a reason
    expect(listSigners(inPackageJson(text))).toStrictEqual({
      isOk: false,
      reason: expect.any(String) as unknown,
    });
  });

  test("names signers as okf.config.json spells them", () => {
    // When/Then - the setting's own name, in the config file
    expect(listSigners(inConfigFile('{"signers":1}'))).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^`signers` in okf\.config\.json must map/u
      ) as unknown,
    });
  });
});

describe("findSigner", () => {
  test.each([
    { description: "no package.json", files: NO_CONFIG_FILES },
    {
      description: "a package.json that isn't an object",
      files: inPackageJson("[]"),
    },
    { description: "no signers", files: inPackageJson('{"okf":{}}') },
    {
      description: "signers that don't list the login",
      files: inPackageJson('{"okf":{"signers":{"ann":"human:ann"}}}'),
    },
  ])("finds no one in $description", ({ files }) => {
    // When/Then - nobody to sign as
    expect(findSigner({ files, login: "jj" })).toStrictEqual({
      isOk: true,
      value: undefined,
    });
  });

  test("finds an Enterprise Managed User's login", () => {
    // Given - a login with a shortcode
    const files = inPackageJson(
      JSON.stringify({ okf: { signers: { jdoe_acme: "human:jdoe" } } })
    );

    // When/Then - the actor
    expect(findSigner({ files, login: "jdoe_acme" })).toStrictEqual({
      isOk: true,
      value: "human:jdoe",
    });
  });

  test("finds a login whatever its case, ignoring the rest of the block", () => {
    // Given - signers beside a key this version can't read
    const files = inPackageJson(
      JSON.stringify({
        okf: { rules: { "tag-case": "warn" }, signers: { jj: "human:jj" } },
      })
    );

    // When/Then - the actor
    expect(findSigner({ files, login: "JJ" })).toStrictEqual({
      isOk: true,
      value: "human:jj",
    });
  });

  test("refuses an okf block that isn't an object", () => {
    // When/Then - the same reason readOkfConfig gives
    expect(
      findSigner({ files: inPackageJson('{"okf":1}'), login: "jj" })
    ).toStrictEqual({
      isOk: false,
      reason: "`okf` in package.json must be an object.",
    });
  });
});
