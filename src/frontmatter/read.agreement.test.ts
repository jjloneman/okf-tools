/*
 * The reader `okf status`, `okf tags` and `okf index` share, held to the
 * readers `okf check`'s rules use, on values OKF reads as absent or as one
 * item (§11.2), so every command reads a record the same way.
 */

import { describe, expect, test } from "vitest";

import { findLines } from "#test/house-rules";
import { concept } from "#test/repo";
import { findHits } from "#test/spec-rules";

import { readCheckedFile } from "../check-file.ts";
import { isConcept, readParsed } from "../spec-readers.ts";
import { readCurrentEvents } from "../trust-events.ts";
import { getTrustTier, readRecordSummary } from "./read.ts";

/** Whose sign-off the summaries are read for. */
const SIGNER = "human:a";

/**
 * Generated times and events on which the trust tier, `I204` and the trust
 * rules must agree, none ahead of the clock, where they differ by design.
 */
const TRUST_CORPUS = [
  {
    description: "history before the change and a current event",
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00Z }",
      "verified:",
      `  - { by: ${SIGNER}, at: 2026-12-02T00:00:00Z }`,
      `  - { by: ${SIGNER}, at: 2026-12-06T00:00:00Z }`,
    ],
  },
  {
    description: "only history",
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00Z }",
      "verified:",
      `  - { by: ${SIGNER}, at: 2026-12-02T00:00:00Z }`,
      "  - { by: team:b, at: 2026-12-03T00:00:00Z }",
    ],
  },
  {
    description: "an event earlier in the second of a sub-second change",
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00.900Z }",
      `verified: { by: ${SIGNER}, at: 2026-12-05T00:00:00Z }`,
    ],
  },
  {
    description: "an event at the change's millisecond",
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00.900Z }",
      `verified: { by: ${SIGNER}, at: 2026-12-05T00:00:00.900Z }`,
    ],
  },
  {
    description: "a date-only event on the change's day",
    lines: [
      "generated: { by: a/1, at: 2026-12-05 }",
      `verified: { by: ${SIGNER}, at: 2026-12-05 }`,
    ],
  },
  {
    description: "an event with an offset after the change",
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00Z }",
      `verified: { by: ${SIGNER}, at: 2026-12-05T02:00:00+01:00 }`,
    ],
  },
  {
    description: "an event with no at beside history",
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00Z }",
      `verified: [ { by: ${SIGNER} }, { by: ${SIGNER}, at: 2026-12-01T00:00:00Z } ]`,
    ],
  },
  {
    description: "an unreadable event",
    isDated: false,
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00Z }",
      `verified: { by: ${SIGNER}, at: soon }`,
    ],
  },
  {
    description: "two actors, one current",
    lines: [
      "generated: { by: a/1, at: 2026-12-05T00:00:00Z }",
      "verified:",
      `  - { by: ${SIGNER}, at: 2026-12-01T00:00:00Z }`,
      "  - { by: team:b, at: 2026-12-06T00:00:00Z }",
    ],
  },
] satisfies readonly {
  /** What the record holds. @example "only history" */
  description: string;

  /** Whether any event can be dated, so `I204` can judge. @example false */
  isDated?: boolean;

  /** Its frontmatter lines. @example `["generated: { … }"]` */
  lines: readonly string[];
}[];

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

  test.each(TRUST_CORPUS)(
    "agrees with I204 and the trust rules on $description",
    ({ isDated = true, lines }) => {
      // Given - a record with that generated and those events
      const text = concept(lines);

      // When - reading the trust tier, the events the trust rules count,
      // and okf check's findings
      const summary = readRecordSummary({ text, verifiedBy: SIGNER });
      const parsed = readAsCheck(text);
      const isCurrent = getTrustTier(summary ?? { generatedAt: undefined });
      const hits = findHits({ code: "I204", files: { "kb/a.md": text } });

      /*
       * Then - a current event for the tier exactly when the trust rules
       * count one, and I204 exactly when there's none but one can be dated,
       * since W101 reports a time that can't be read
       */
      expect(isCurrent !== "unverified").toBe(
        parsed !== undefined && readCurrentEvents(parsed).length > 0
      );

      expect(hits.length > 0).toBe(isCurrent === "unverified" && isDated);
    }
  );

  test("counts an event ahead of the clock for the tier, not the trust rules", () => {
    // Given - the only event dated ahead of the clock
    const text = concept([
      "generated: { by: a/1, at: 2026-12-01T00:00:00Z }",
      `verified: { by: ${SIGNER}, at: 2999-01-01T00:00:00Z }`,
    ]);

    // When - reading the tier and the events the trust rules count
    const summary = readRecordSummary({ text, verifiedBy: SIGNER });
    const parsed = readAsCheck(text);

    // Then - current by §5.3, which reads no clock, but not okf-tools'
    expect(getTrustTier(summary ?? { generatedAt: undefined })).toBe(
      "human-reviewed"
    );

    expect(parsed === undefined ? [] : readCurrentEvents(parsed)).toEqual([]);
  });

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
