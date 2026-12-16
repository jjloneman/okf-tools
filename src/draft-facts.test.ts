import { describe, expect, test } from "vitest";

import { type DraftFacts, readDraftFacts } from "./draft-facts.ts";

/** Every fact `T001` can give, as a drafts file holds them. */
const FACTS: DraftFacts = {
  change: "sources",
  changedAt: "2026-10-03T09:05:00Z",
  changedBy: "claude-code/1.0",
  changedKeys: ["description"],
  reason: "src/check.ts changed",
  signedOffAt: "2026-10-02T15:00:00Z",
  signedOffBy: "human:a",
};

describe("readDraftFacts", () => {
  test("reads every fact", () => {
    // When/Then - the facts as written, and nothing else
    expect(readDraftFacts({ ...FACTS, extra: true })).toStrictEqual(FACTS);
  });

  test("drops an optional fact of another type", () => {
    // Given - a change it doesn't know, a signer that isn't text, keys that
    // aren't all text, and an empty reason
    const value = {
      ...FACTS,
      change: "body",
      changedBy: 1,
      changedKeys: ["title", 1],
      reason: "",
    };

    // When/Then - only the three it needs
    expect(readDraftFacts(value)).toStrictEqual({
      changedAt: FACTS.changedAt,
      signedOffAt: FACTS.signedOffAt,
      signedOffBy: FACTS.signedOffBy,
    });
  });

  test("drops changed keys that aren't a list", () => {
    // When/Then - every other fact
    const { changedKeys: _changedKeys, ...rest } = FACTS;

    expect(readDraftFacts({ ...FACTS, changedKeys: "title" })).toStrictEqual(
      rest
    );
  });

  test.each([
    { description: "nothing", value: undefined },
    { description: "a reason that isn't text", value: { reason: [] } },
    { description: "no time it changed", value: { ...FACTS, changedAt: 1 } },
    {
      description: "no time it was signed off",
      value: { ...FACTS, signedOffAt: undefined },
    },
    { description: "no signer", value: { ...FACTS, signedOffBy: null } },
  ])("reads $description as no facts", ({ value }) => {
    // When/Then - nothing
    expect(readDraftFacts(value)).toBeUndefined();
  });
});
