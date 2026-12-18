import { describe, expect, test } from "vitest";

import { parseFrontmatter } from "./shared.ts";
import { readTrustTimes } from "./trust-times.ts";

/** A sign-off time the fabricated records below share. */
const AT = "2026-10-01T15:00:00Z";

describe("readTrustTimes", () => {
  test("reads generated.at and each verified event", () => {
    // Given - a record generated and signed off once
    const doc = parseFrontmatter(
      `generated: { by: a/1, at: ${AT} }\nverified: { by: human:b, at: ${AT} }\n`
    );

    // When - reading its trust times
    const times = readTrustTimes(doc);

    // Then - both are read
    expect(times).toStrictEqual({
      generatedAt: AT,
      verifications: [{ at: AT, by: "human:b" }],
    });
  });

  test.each([
    { by: "", description: "no by" },
    { by: "by: ~, ", description: "a null by" },
    { by: 'by: "", ', description: "an empty by" },
  ])("ignores a generated with $description (§5.2, §11.2)", ({ by }) => {
    // Given - a generated missing its required by
    const doc = parseFrontmatter(`generated: { ${by}at: ${AT} }\n`);

    // When - reading its trust times
    const times = readTrustTimes(doc);

    // Then - no generated.at
    expect(times.generatedAt).toBeUndefined();
  });

  test("skips a verified event missing its by or at", () => {
    // Given - a list of entries, one whole and two partial
    const doc = parseFrontmatter(
      `verified:\n  - { by: human:b, at: ${AT} }\n  - { by: human:c }\n  - { at: ${AT} }\n`
    );

    // When - reading its trust times
    const times = readTrustTimes(doc);

    // Then - only the whole entry counts
    expect(times.verifications).toStrictEqual([{ at: AT, by: "human:b" }]);
  });

  test("reads an event's display name, and drops one that isn't a name", () => {
    // Given - one event with a name, one with a blank one
    const doc = parseFrontmatter(
      [
        "verified:",
        `  - { by: human:b, at: ${AT}, x-okf-display-name: "Ada Lovelace" }`,
        `  - { by: human:c, at: ${AT}, x-okf-display-name: " " }`,
        "",
      ].join("\n")
    );

    // When - reading its trust times
    const times = readTrustTimes(doc);

    // Then - the name beside its actor, and none for the blank one
    expect(times.verifications).toStrictEqual([
      { at: AT, by: "human:b", displayName: "Ada Lovelace" },
      { at: AT, by: "human:c" },
    ]);
  });
});
