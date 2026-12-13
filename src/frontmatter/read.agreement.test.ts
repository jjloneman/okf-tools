/*
 * The reader `okf status`, `okf tags` and `okf index` share, held to the
 * readers `okf check`'s rules use, on values OKF reads as absent or as one
 * item (§11.2), so every command reads a record the same way.
 */
import { describe, expect, test } from "vitest";

import { findLines } from "#test/house-rules";
import { concept } from "#test/repo";

import { readCheckedFile } from "../check-engine.ts";
import { isConcept, readParsed } from "../spec-readers.ts";
import { readCurrentEvents } from "../trust-rules.ts";
import { getTrustTier, readRecordSummary } from "./read.ts";

/** Whose sign-off the summaries are read for. */
const SIGNER = "human:a";

/** Read a record's text as `okf check`'s rules read it. */
function readAsCheck(text: string): ReturnType<typeof readParsed> {
  return readParsed(
    readCheckedFile({
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      text,
    })
  );
}

describe("readRecordSummary, beside okf check's readers", () => {
  test.each([
    { description: "a single tag", lines: ["tags: finance"] },
    {
      description: "a single value holding commas",
      lines: ["tags: finance, revenue"],
    },
    { description: "a list holding nulls", lines: ["tags: [~, null, real]"] },
    { description: "a list of nulls alone", lines: ["tags: [~, null]"] },
    { description: "a null", lines: ["tags: ~"] },
    { description: "a null tagged as a string", lines: ["tags: !!str ~"] },
  ])("agrees with H001 on whether $description is any tags", ({ lines }) => {
    // Given - a record whose tags are written that way
    const text = concept(lines);

    // When - reading its tags, and running H001 over it
    const tags = readRecordSummary({ text, verifiedBy: SIGNER })?.tags ?? [];
    const hits = findLines({
      files: { "kb/a.md": text },
      rules: { "tags-required": "warn" },
    });

    // Then - no tags read exactly when H001 says it has none
    expect(tags.length === 0).toBe(hits.length > 0);
  });

  test.each([
    {
      description: "a generated with a by",
      generated: "{ by: a/1, at: 2026-12-05T00:00:00Z }",
    },
    {
      description: "a generated with no by",
      generated: "{ at: 2026-12-05T00:00:00Z }",
    },
    {
      description: "a generated with a null by",
      generated: "{ by: ~, at: 2026-12-05T00:00:00Z }",
    },
    {
      description: "a generated whose by is a list",
      generated: "{ by: [a/1], at: 2026-12-05T00:00:00Z }",
    },
  ])(
    "agrees with the trust rules on whether a sign-off holds over $description",
    ({ generated }) => {
      // Given - a sign-off older than generated.at
      const text = concept([
        `generated: ${generated}`,
        `verified: { by: ${SIGNER}, at: 2026-12-02T00:00:00Z }`,
      ]);

      // When - reading the trust tier, and the events the trust rules count
      const summary = readRecordSummary({ text, verifiedBy: SIGNER });
      const parsed = readAsCheck(text);

      // Then - the sign-off counts for both or for neither
      expect(summary === undefined || parsed === undefined).toBe(false);

      expect(getTrustTier(summary ?? { generatedAt: undefined })).toBe(
        parsed !== undefined && readCurrentEvents(parsed).length > 0
          ? "human-reviewed"
          : "unverified"
      );
    }
  );

  test.each([
    { description: "a null", value: "~" },
    { description: "an empty value", value: '""' },
    { description: "only spaces", value: '"   "' },
    { description: "a null tagged as a string", value: "!!str null" },
    { description: "text", value: "Decision" },
  ])(
    "agrees with okf check on whether a type of $description is one",
    ({ value }) => {
      // Given - a record with that type
      const text = `---\ntype: ${value}\n---\n`;

      // When - reading its type, and asking okf check whether it's a concept
      const type = readRecordSummary({ text, verifiedBy: SIGNER })?.type;
      const parsed = readAsCheck(text);

      // Then - a type read exactly when okf check counts a concept (§3.2)
      expect(type !== undefined).toBe(
        parsed !== undefined && isConcept(parsed)
      );
    }
  );
});
