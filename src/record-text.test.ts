import { describe, expect, test } from "vitest";

import { concept } from "#test/records";
import { draftRecord, record, refusedRecord } from "#test/repo";
import { findHits } from "#test/spec-rules";

import { checkRecordText } from "./record-text.ts";

/** A draft generated far ahead of the clock. */
const AHEAD = record([
  "type: Decision",
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2999-01-01T00:00:00Z }",
]);

/** A draft whose generation time has no offset, which §5 can't read. */
const UNREADABLE = record([
  "type: Decision",
  "status: draft",
  "generated: { by: claude-code/2.1.316, at: 2999-01-01 00:00:00 }",
]);

describe("checkRecordText", () => {
  test("reads a draft as an unverified record", () => {
    // When - checking a draft
    const checked = checkRecordText({
      displayName: undefined,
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
      expected: { kind: "notRecord", problem: "has no frontmatter block" },
      text: "# A\n",
    },
    {
      description: "frontmatter with no type",
      expected: {
        kind: "notRecord",
        problem: "has no `type` in its frontmatter, or an empty one",
      },
      text: record(["title: A"]),
    },
    {
      description: "frontmatter that's a list",
      expected: {
        kind: "invalid",
        problem: "frontmatter isn't a mapping of keys to values",
      },
      text: "---\n- type: Decision\n---\n",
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
    {
      description: "a generation time §5 can't read, even one still to come",
      expected: {
        kind: "invalid",
        problem:
          "generated.at 2999-01-01 00:00:00 isn't a date-time with an offset or a date (§5), so no sign-off can be dated against it; run okf touch to stamp it again",
      },
      text: UNREADABLE,
    },
    {
      description: "a generation time with control codes, as one line",
      expected: {
        kind: "invalid",
        problem:
          "generated.at 2099 [31mRED isn't a date-time with an offset or a date (§5), so no sign-off can be dated against it; run okf touch to stamp it again",
      },
      text: record([
        "type: Decision",
        "status: draft",
        String.raw`generated: { by: claude-code/2.1.316, at: "2099\e[31mRED‮" }`,
      ]),
    },
  ])("refuses $description for an edit", ({ expected, text }) => {
    // When/Then - what it is
    expect(
      checkRecordText({
        displayName: undefined,
        isReadOnly: false,
        text,
        verifiedBy: "human:jj",
      })
    ).toMatchObject(expected);
  });

  test.each([
    { description: "a layout the sign-off refuses", text: refusedRecord("A") },
    { description: "a generation time ahead of the clock", text: AHEAD },
    { description: "a generation time §5 can't read", text: UNREADABLE },
  ])("reads $description as a record for a report", ({ text }) => {
    // When/Then - a record, since a report edits nothing
    expect(
      checkRecordText({
        displayName: undefined,
        isReadOnly: true,
        text,
        verifiedBy: "human:jj",
      })
    ).toMatchObject({ kind: "record" });
  });

  test.each([
    { description: "a concept", text: concept([]) },
    { description: "no frontmatter", text: "# A\n" },
    { description: "an empty block", text: "---\n---\n# A\n" },
    { description: "no type", text: record(["title: A"]) },
    { description: "an empty type", text: record(['type: ""']) },
    { description: "a null type", text: record(["type: ~"]) },
    { description: "a blank type", text: record(['type: "  "']) },
    { description: "a number type", text: record(["type: 5"]) },
    { description: "a boolean type", text: record(["type: true"]) },
    { description: "a list type", text: record(["type: [Decision]"]) },
    { description: "a mapping type", text: record(["type: { a: b }"]) },
    { description: "a type by alias", text: record(["x: &t D", "type: *t"]) },
    { description: "a list block", text: "---\n- type: Decision\n---\n" },
    { description: "a scalar block", text: "---\nDecision\n---\n" },
  ])("agrees with okf check on $description", ({ text }) => {
    // When - listing it, and checking it as okf check does
    const { kind } = checkRecordText({
      displayName: undefined,
      isReadOnly: true,
      text,
      verifiedBy: "human:jj",
    });
    const files = { "kb/a.md": text };

    // Then - not a record exactly when W120 says it isn't a concept, and
    // refused exactly when E002 says its frontmatter isn't a mapping
    expect({
      isInvalid: kind === "invalid",
      isNotRecord: kind === "notRecord",
    }).toStrictEqual({
      isInvalid: findHits({ code: "E002", files }).length > 0,
      isNotRecord: findHits({ code: "W120", files }).length > 0,
    });
  });
});
