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
});
