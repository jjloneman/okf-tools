import { describe, expect, test } from "vitest";

import { listSigningActors } from "./signing-actors.ts";

describe("listSigningActors", () => {
  test.each([
    { actors: [], description: "no package.json", text: undefined },
    { actors: [], description: "no one", text: '{"okf":{}}' },
    {
      actors: ["human:jj"],
      description: "okf.verifiedBy alone",
      text: '{"okf":{"verifiedBy":"human:jj"}}',
    },
    {
      actors: ["human:jj", "human:ann"],
      description: "okf.verifiedBy, then each other signer once",
      text: '{"okf":{"signers":{"ann":"human:ann","jj":"human:jj"},"verifiedBy":"human:jj"}}',
    },
  ])("lists $description", ({ actors, text }) => {
    // When/Then - the actors
    expect(listSigningActors(text)).toStrictEqual({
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
    expect(listSigningActors(text)).toStrictEqual({
      isOk: false,
      reason: expect.any(String) as unknown,
    });
  });
});
