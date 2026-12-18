import { describe, expect, test } from "vitest";

import { VERIFIED_BY } from "#test/records";
import {
  GROWTH_FACTOR,
  LINEAR_TIME_OPTIONS,
  MAX_GROWTH_RATIO,
  measureGrowth,
  RUN_LENGTH,
} from "#test/timing";

import { revokeRecord } from "./revoke.ts";

/** What every refusal of a layout tells the person to do. */
const HAND_EDIT_HINT = "; edit the record by hand";

/** Wrap frontmatter lines in fences, with a body after. */
function withFences(lines: readonly string[]): string {
  return `---\n${lines.join("\n")}\n---\n# Title\n`;
}

describe("revokeRecord", () => {
  test.each([
    {
      description: "a lone inline entry, with its field",
      expected: ["title: A", "status: draft"],
      lines: [
        "title: A",
        "status: stable",
        `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T13:30:00Z }`,
      ],
    },
    {
      description: "a lone block entry, with its trailing comment",
      expected: ["status: draft", "title: A"],
      lines: [
        "status: stable",
        "verified:",
        `  by: ${VERIFIED_BY}`,
        "  at: 2026-10-02T13:30:00Z",
        "  # signed after review",
        "title: A",
      ],
    },
    {
      description: "every entry of a list being the signer's",
      expected: ["status: draft"],
      lines: [
        "status: stable",
        "verified:",
        `  - { by: ${VERIFIED_BY}, at: 2026-10-01T00:00:00Z }`,
        `  - by: ${VERIFIED_BY}`,
        "    at: 2026-10-02T00:00:00Z",
      ],
    },
    {
      description: "the signer's items from an inline list",
      expected: [
        "status: draft",
        "verified: [ { by: human:a }, { by: human:b } ]",
      ],
      lines: [
        "status: stable",
        `verified: [ { by: ${VERIFIED_BY} }, { by: human:a }, { by: ${VERIFIED_BY} }, { by: human:b } ]`,
      ],
    },
    {
      description:
        "the signer's items from a block list, keeping comments, and stable while another's sign-off holds",
      expected: [
        "status: stable",
        "verified:",
        "  # the reviewers",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
        "stale_after: 2027-01-01T00:00:00Z",
      ],
      lines: [
        "status: stable",
        "verified:",
        "  # the reviewers",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
        `  - !!str by: ${VERIFIED_BY}`,
        "    at: 2026-10-02T00:00:00Z",
        "stale_after: 2027-01-01T00:00:00Z",
      ],
    },
    {
      description:
        "the signer's entry, setting stable back when another's is outdated",
      expected: [
        "status: draft",
        "generated: { by: claude-code/model, at: 2026-10-01T12:00:00Z }",
        "verified:",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
      ],
      lines: [
        "status: stable",
        "generated: { by: claude-code/model, at: 2026-10-01T12:00:00Z }",
        "verified:",
        "  - { by: human:a, at: 2026-10-01T00:00:00Z }",
        `  - { by: ${VERIFIED_BY}, at: 2026-10-02T00:00:00Z }`,
      ],
    },
    {
      description:
        "the signer's entry, keeping stable on another's dated ahead of the clock",
      expected: [
        "status: stable",
        "verified: [{ by: human:a, at: 2999-01-01T00:00:00Z }]",
      ],
      lines: [
        "status: stable",
        `verified: [{ by: human:a, at: 2999-01-01T00:00:00Z }, { by: ${VERIFIED_BY} }]`,
      ],
    },
    {
      description: "a lone block entry, keeping a comment that starts its line",
      expected: ["status: draft", "", "# the next field", "title: A"],
      lines: [
        "status: stable",
        "verified:",
        `  by: ${VERIFIED_BY}`,
        "  at:",
        "  # signed after review",
        "",
        "# the next field",
        "title: A",
      ],
    },
    {
      description: "a quoted stable status, keeping its quotes",
      expected: ['status: "draft"'],
      lines: ['status: "stable"', `verified: { by: ${VERIFIED_BY} }`],
    },
    {
      description: "a status other than stable, which stays",
      expected: ["status: deprecated"],
      lines: ["status: deprecated", `verified: { by: ${VERIFIED_BY} }`],
    },
    {
      description: "a record with no status, which gains it, after the rest",
      expected: ["type: Decision", "status: draft"],
      lines: ["type: Decision", `verified: [{ by: ${VERIFIED_BY} }]`],
    },
    {
      description: "a record with no status, which gains it before generated",
      expected: [
        "type: Decision",
        "status: draft",
        "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
        "title: A",
      ],
      lines: [
        "type: Decision",
        "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
        `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T00:00:00Z }`,
        "title: A",
      ],
    },
    {
      description: "a record with an empty status, written over",
      expected: ["status: draft", "type: Decision"],
      lines: ["status:", "type: Decision", `verified: { by: ${VERIFIED_BY} }`],
    },
    {
      description: "a record with no status that another's sign-off holds",
      expected: [
        "type: Decision",
        "verified: [{ by: human:a, at: 2026-10-02T00:00:00Z }]",
      ],
      lines: [
        "type: Decision",
        `verified: [{ by: human:a, at: 2026-10-02T00:00:00Z }, { by: ${VERIFIED_BY} }]`,
      ],
    },
  ])("takes out $description", ({ expected, lines }) => {
    // When - revoking the signer's sign-off
    const result = revokeRecord({
      text: withFences(lines),
      verifiedBy: VERIFIED_BY,
    });

    // Then - the entries gone, and everything else kept
    expect(result).toStrictEqual({ isOk: true, text: withFences(expected) });
  });

  test("leaves only a draft status when the sign-off was all it held", () => {
    // Given - frontmatter of only the signer's entry, with CRLF breaks
    const text = `---\r\nverified: { by: ${VERIFIED_BY} }\r\n---\r\nBody\r\n`;

    // When - revoking it
    const result = revokeRecord({ text, verifiedBy: VERIFIED_BY });

    // Then - the status in the field's place, the fences and body kept
    expect(result).toStrictEqual({
      isOk: true,
      text: "---\r\nstatus: draft\r\n---\r\nBody\r\n",
    });
  });

  test.each([
    { description: "no verified", lines: ["status: stable"] },
    {
      description: "a null verified",
      lines: ["status: stable", "verified: ~"],
    },
    {
      description: "someone else's entry only",
      lines: ["status: stable", "verified: { by: human:a }"],
    },
    {
      description: "entries with no by, or a null one",
      lines: ["verified:", "  - { at: 2026-10-01T00:00:00Z }", "  - { by: ~ }"],
    },
    { description: "no fields at all", lines: ["# only a comment"] },
  ])(
    "says there's no sign-off to take out, given $description",
    ({ lines }) => {
      // When - revoking the signer's sign-off
      const result = revokeRecord({
        text: withFences(lines),
        verifiedBy: VERIFIED_BY,
      });

      // Then - refused as having none, with nothing edited
      expect(result).toStrictEqual({
        isOk: false,
        kind: "noSignOff",
        reason: `no sign-off by ${VERIFIED_BY}`,
      });
    }
  );

  test.each([
    {
      description: "a signer whose name holds a line break",
      expected: {
        kind: "invalidParams",
        reason: "the signer's name holds a line break",
      },
      lines: [`verified: { by: ${VERIFIED_BY} }`],
      verifiedBy: "human:\njj",
    },
    {
      description: "frontmatter that isn't valid YAML",
      expected: { kind: "invalidYaml" },
      lines: ["verified: [", "title: : :"],
      verifiedBy: VERIFIED_BY,
    },
    {
      description:
        "a verified list over several lines, the signer's item sharing a line",
      expected: {
        kind: "unsupportedLayout",
        reason: `a \`verified\` item shares its line with another${HAND_EDIT_HINT}`,
      },
      lines: [`verified: [ { by: ${VERIFIED_BY} },`, "  { by: human:a } ]"],
      verifiedBy: VERIFIED_BY,
    },
    {
      description: "the signer's item starting on the line after its -",
      expected: {
        kind: "unsupportedLayout",
        reason: `a \`verified\` item doesn't start on its \`-\` line${HAND_EDIT_HINT}`,
      },
      lines: [
        "verified:",
        "  -",
        `    by: ${VERIFIED_BY}`,
        "  - { by: human:a }",
      ],
      verifiedBy: VERIFIED_BY,
    },
    {
      description: "a stable status with an anchor",
      expected: {
        kind: "unsupportedLayout",
        reason: `\`status\` has an anchor, an alias or a tag${HAND_EDIT_HINT}`,
      },
      lines: [
        "status: &s stable",
        `verified: { by: ${VERIFIED_BY} }`,
        "previous: *s",
      ],
      verifiedBy: VERIFIED_BY,
    },
    {
      description: "a status that's an alias of stable",
      expected: {
        kind: "unsupportedLayout",
        reason: `\`status\` has an anchor, an alias or a tag${HAND_EDIT_HINT}`,
      },
      lines: [
        "previous: &s stable",
        "status: *s",
        `verified: { by: ${VERIFIED_BY} }`,
      ],
      verifiedBy: VERIFIED_BY,
    },
    {
      description: "a stable status with a tag",
      expected: {
        kind: "unsupportedLayout",
        reason: `\`status\` has an anchor, an alias or a tag${HAND_EDIT_HINT}`,
      },
      lines: ["status: !!str stable", `verified: { by: ${VERIFIED_BY} }`],
      verifiedBy: VERIFIED_BY,
    },
    {
      description: "an entry holding an anchor another field uses",
      expected: {
        kind: "unsupportedLayout",
        reason: `taking the sign-off out would break an alias: the alias \`*n\` names no anchor set before it${HAND_EDIT_HINT}`,
      },
      lines: [`verified: [{ by: ${VERIFIED_BY}, note: &n hi }]`, "title: *n"],
      verifiedBy: VERIFIED_BY,
    },
  ])("refuses $description", ({ expected, lines, verifiedBy }) => {
    // When - revoking the sign-off
    const result = revokeRecord({ text: withFences(lines), verifiedBy });

    // Then - refused, saying why
    expect(result).toMatchObject({ isOk: false, ...expected });
  });

  test(
    "takes an item out of an inline list with long runs of blanks in linear time",
    LINEAR_TIME_OPTIONS,
    () => {
      // Given - #352's probe: runs of spaces and tabs inside an inline list
      const run = " \t".repeat(RUN_LENGTH / 2);
      const textWith = (blanks: string): string =>
        withFences([
          "status: stable",
          `verified: [ { by: human:a },${blanks}{ by: ${VERIFIED_BY} }${blanks}]`,
        ]);

      // When - revoking the signer's sign-off, timed at two sizes
      const result = revokeRecord({
        text: textWith(run),
        verifiedBy: VERIFIED_BY,
      });
      const growth = measureGrowth({
        call: (pairs) =>
          revokeRecord({
            text: textWith(" \t".repeat(pairs)),
            verifiedBy: VERIFIED_BY,
          }),
        size: RUN_LENGTH / 2 / GROWTH_FACTOR,
      });

      // Then - the item gone, the blanks around the list kept, and the time
      // grew with the input
      expect(result).toStrictEqual({
        isOk: true,
        text: withFences([
          "status: draft",
          `verified: [ { by: human:a }${run}]`,
        ]),
      });

      expect(growth).toBeLessThan(MAX_GROWTH_RATIO);
    }
  );

  test("refuses a record with no frontmatter", () => {
    // When - revoking a sign-off from a file with none
    const result = revokeRecord({ text: "# Title\n", verifiedBy: VERIFIED_BY });

    // Then - refused as having no frontmatter
    expect(result).toMatchObject({ isOk: false, kind: "noFrontmatter" });
  });
});
