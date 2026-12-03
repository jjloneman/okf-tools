import { describe, expect, test } from "vitest";

import { draftRecord, record, refusedRecord } from "#test/repo";

import { checkRecordText } from "./record-text.ts";

/** A draft generated far ahead of the clock. */
const AHEAD = record([
  "type: Decision",
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2999-01-01T00:00:00Z }",
]);

describe("checkRecordText", () => {
  test("reads a draft as an unverified record", () => {
    // When - checking a draft
    const checked = checkRecordText({
      isReadOnly: false,
      text: draftRecord("A"),
      verifiedBy: "human:jj",
    });

    // Then - a record, unverified for the actor
    expect(checked).toMatchObject({
      kind: "record",
      record: { state: "unverified", text: draftRecord("A") },
    });
  });

  test.each([
    {
      description: "frontmatter that isn't valid YAML",
      expected: { kind: "invalid" },
      text: "---\ntitle: [\n---\n",
    },
    {
      description: "no frontmatter",
      expected: { kind: "notRecord" },
      text: "# A\n",
    },
    {
      description: "a layout the sign-off refuses",
      expected: { kind: "invalid" },
      text: refusedRecord("Decision"),
    },
    {
      description: "a generation time ahead of the clock",
      expected: {
        kind: "invalid",
        problem: "generated.at is ahead of the clock; fix its time zone",
      },
      text: AHEAD,
    },
  ])("refuses $description for an edit", ({ expected, text }) => {
    // When/Then - what it is
    expect(
      checkRecordText({ isReadOnly: false, text, verifiedBy: "human:jj" })
    ).toMatchObject(expected);
  });

  test.each([
    { description: "a layout the sign-off refuses", text: refusedRecord("A") },
    { description: "a generation time ahead of the clock", text: AHEAD },
  ])("reads $description as a record for a report", ({ text }) => {
    // When/Then - a record, since a report edits nothing
    expect(
      checkRecordText({ isReadOnly: true, text, verifiedBy: "human:jj" })
    ).toMatchObject({ kind: "record" });
  });
});
