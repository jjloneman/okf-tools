import { describe, expect, test } from "vitest";

import {
  NEW_STAMP,
  OLD_STAMP,
  record,
  STAMP_AT,
  STAMP_BY,
  VERIFIED_BY,
} from "#test/records";

import { revokeRecord } from "./revoke.ts";
import { touchRecord } from "./touch.ts";

/** A current sign-off of the signer's, which a revocation takes out. */
const SIGNED = `verified: { by: ${VERIFIED_BY}, at: 2026-10-02T13:30:00Z }`;

/** Re-stamp a record and set it back to draft. */
function draft(text: string): ReturnType<typeof touchRecord> {
  return touchRecord({
    at: STAMP_AT,
    by: STAMP_BY,
    reason: undefined,
    shouldDraft: true,
    text,
  });
}

describe("touchRecord setting a record back to draft", () => {
  test.each([
    {
      after: [
        "type: Decision",
        "status: draft",
        `generated: ${NEW_STAMP}`,
        SIGNED,
      ],
      before: ["type: Decision", `generated: ${OLD_STAMP}`, SIGNED],
      description: "no status, adding it right before generated",
    },
    {
      after: [
        "  type: Decision",
        "  # who wrote it",
        "  status: draft",
        "  generated:",
        `    by: "${STAMP_BY}"`,
        `    at: "${STAMP_AT}"`,
      ],
      before: [
        "  type: Decision",
        "  # who wrote it",
        "  generated:",
        "    by: a/1",
        "    at: 2026-10-01T15:00:00Z",
      ],
      description: "no status, indented, below a comment",
    },
    {
      after: [
        "type: Decision",
        "status: draft",
        SIGNED,
        `generated: ${NEW_STAMP}`,
      ],
      before: ["type: Decision", SIGNED],
      description: "no status or generated, adding it before verified",
    },
    {
      after: ["type: Decision", "status: draft", `generated: ${NEW_STAMP}`],
      before: ["type: Decision"],
      description: "no status, generated or verified, adding both at the end",
    },
    {
      after: ["status: draft # why", `generated: ${NEW_STAMP}`],
      before: ["status: # why", `generated: ${OLD_STAMP}`],
      description: "an empty status, keeping its comment",
    },
    {
      after: ["status: draft", `generated: ${NEW_STAMP}`],
      before: ["status: ~", `generated: ${OLD_STAMP}`],
      description: "a null status",
    },
    {
      after: ["status: draft", `generated: ${NEW_STAMP}`],
      before: ['status: ""', `generated: ${OLD_STAMP}`],
      description: "an empty quoted status",
    },
    {
      after: ["status: draft", `generated: ${NEW_STAMP}`],
      before: ["status: []", `generated: ${OLD_STAMP}`],
      description: "an empty list, which OKF reads as absent",
    },
    {
      after: ["status: draft", `&g generated: ${NEW_STAMP}`],
      before: [`&g generated: ${OLD_STAMP}`],
      description: "no status, before a generated key with an anchor",
    },
    {
      after: ["status: published", `generated: ${NEW_STAMP}`],
      before: ["status: published", `generated: ${OLD_STAMP}`],
      description: "a status OKF doesn't define, which stays",
    },
  ])("drafts a record with $description", ({ after, before }) => {
    // When/Then - the status written, beside the new stamp
    expect(draft(record(before))).toStrictEqual({
      isOk: true,
      text: record(after),
    });
  });

  test("keeps the CRLF line breaks around the line it adds", () => {
    // Given - a record with no status, with CRLF breaks
    const text = record([
      "type: Decision",
      `generated: ${OLD_STAMP}`,
    ]).replaceAll("\n", "\r\n");

    // When/Then - the new line ends in one too
    expect(draft(text)).toStrictEqual({
      isOk: true,
      text: record([
        "type: Decision",
        "status: draft",
        `generated: ${NEW_STAMP}`,
      ]).replaceAll("\n", "\r\n"),
    });
  });

  test("leaves a record with no status alone unless asked", () => {
    // When - re-stamping without drafting
    const result = touchRecord({
      at: STAMP_AT,
      by: STAMP_BY,
      reason: undefined,
      shouldDraft: false,
      text: record([`generated: ${OLD_STAMP}`]),
    });

    // Then - only the stamp changed
    expect(result).toStrictEqual({
      isOk: true,
      text: record([`generated: ${NEW_STAMP}`]),
    });
  });

  test.each([
    {
      description: "frontmatter in braces with no status",
      lines: [`{ type: Decision, generated: ${OLD_STAMP} }`],
      problem:
        "the frontmatter isn't a block mapping, so `status: draft` can't be added to it",
    },
    {
      description: "a stable status with an anchor",
      lines: ["status: &s stable", `generated: ${OLD_STAMP}`],
      problem: "`status` has an anchor, an alias or a tag",
    },
    {
      description: "a status that's an alias of stable",
      lines: ["phase: &p stable", "status: *p", `generated: ${OLD_STAMP}`],
      problem: "`status` has an anchor, an alias or a tag",
    },
    {
      description: "an empty status with a tag",
      lines: ['status: !!str ""', `generated: ${OLD_STAMP}`],
      problem: "`status` has an anchor, an alias or a tag",
    },
    {
      description: "a status key with no value",
      lines: ["? status", `generated: ${OLD_STAMP}`],
      problem: "`status` has no value to write over",
    },
    {
      description: "an empty block of text as the status",
      lines: ["status: |", `generated: ${OLD_STAMP}`],
      problem: "`status` is an empty block of text",
    },
    {
      description: "frontmatter that's a list",
      lines: ["- a"],
      problem: "the frontmatter isn't a mapping",
    },
  ])("refuses $description", ({ lines, problem }) => {
    // When/Then - refused, rather than re-stamped and left stable
    expect(draft(record(lines))).toStrictEqual({
      isOk: false,
      kind: "unsupportedLayout",
      reason: `${problem}; edit the record by hand`,
    });
  });
});

describe("revokeRecord setting a record back to draft", () => {
  test("refuses to leave a record stable when it can't add the status", () => {
    // Given - a signed-off record whose frontmatter is in braces
    const text = record([`{ type: Decision, ${SIGNED} }`]);

    // When - revoking the sign-off
    const result = revokeRecord({ text, verifiedBy: VERIFIED_BY });

    // Then - refused
    expect(result).toMatchObject({ isOk: false, kind: "unsupportedLayout" });
  });

  test("keeps CRLF line breaks around the line it adds", () => {
    // Given - a signed-off record with no status, with CRLF breaks
    const text = record(["type: Decision", SIGNED, "title: A"]).replaceAll(
      "\n",
      "\r\n"
    );

    // When/Then - the status in the sign-off's place
    expect(revokeRecord({ text, verifiedBy: VERIFIED_BY })).toStrictEqual({
      isOk: true,
      text: record(["type: Decision", "status: draft", "title: A"]).replaceAll(
        "\n",
        "\r\n"
      ),
    });
  });
});
