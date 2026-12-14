import { describe, expect, test } from "vitest";

import { maskStamps, restoreStamps } from "./merge.ts";

/** The token every placeholder holds in these tests. */
const TOKEN = "okf-merge-test";

describe("maskStamps", () => {
  test("masks each run of stamp fields as one line, named for the field above", () => {
    // Given - a signed-off record: one run of stamps, and a reason after tags
    const text = [
      "---",
      "type: Decision",
      "status: stable",
      "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
      "verified:",
      "  - by: human:a",
      "    at: 2026-10-02T00:00:00Z # signed",
      "tags: [a]",
      "x-okf-restamp-reason: a cited file changed",
      "---",
      "# Title",
      "",
    ].join("\n");

    // When - masking it
    const masked = maskStamps({ text, token: TOKEN });

    // Then - one placeholder per run, and each field as written
    expect(masked).toStrictEqual({
      isOk: true,
      stamps: new Map([
        [
          "generated",
          {
            anchor: "type",
            text: "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
          },
        ],
        ["status", { anchor: "type", text: "status: stable" }],
        [
          "verified",
          {
            anchor: "type",
            text: "verified:\n  - by: human:a\n    at: 2026-10-02T00:00:00Z # signed",
          },
        ],
        [
          "x-okf-restamp-reason",
          {
            anchor: "tags",
            text: "x-okf-restamp-reason: a cited file changed",
          },
        ],
      ]),
      text: [
        "---",
        "type: Decision",
        `# ${TOKEN} after "type"`,
        "tags: [a]",
        `# ${TOKEN} after "tags"`,
        "---",
        "# Title",
        "",
      ].join("\n"),
    });
  });

  test("names a run at the top for no field, and keeps CRLF", () => {
    // Given - a record that opens with its status, in CRLF lines
    const text = "---\r\nstatus: draft\r\ntype: Decision\r\n---\r\nBody\r\n";

    // When - masking it
    const masked = maskStamps({ text, token: TOKEN });

    // Then - the placeholder is named for no field, before the same break
    expect(masked).toMatchObject({
      isOk: true,
      text: `---\r\n# ${TOKEN} after ""\r\ntype: Decision\r\n---\r\nBody\r\n`,
    });
  });

  test("leaves a status a sign-off never writes, ending the run", () => {
    // Given - a deprecated record
    const text = [
      "---",
      "type: Decision",
      "status: deprecated",
      "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
      "---",
      "",
    ].join("\n");

    // When - masking it
    const masked = maskStamps({ text, token: TOKEN });

    // Then - the status stays as written, and `generated` is under it
    expect(masked).toMatchObject({
      isOk: true,
      text: `---\ntype: Decision\nstatus: deprecated\n# ${TOKEN} after "status"\n---\n`,
    });
  });

  test("leaves a status that isn't one value", () => {
    // Given - a status that's a list
    const text = "---\ntype: Decision\nstatus: [draft]\n---\n";

    // When/Then - nothing masked
    expect(maskStamps({ text, token: TOKEN })).toStrictEqual({
      isOk: true,
      stamps: new Map(),
      text,
    });
  });

  test("starts a new run after a comment line", () => {
    // Given - a comment between two stamps
    const text = [
      "---",
      "status: draft",
      "# re-stamped by hand",
      "generated: { by: a/1, at: 2026-10-01T00:00:00Z }",
      "---",
      "",
    ].join("\n");

    // When/Then - two placeholders, both named for no field
    expect(maskStamps({ text, token: TOKEN })).toMatchObject({
      isOk: true,
      text: `---\n# ${TOKEN} after ""\n# re-stamped by hand\n# ${TOKEN} after "status"\n---\n`,
    });
  });

  test("masks nothing in frontmatter of only comments", () => {
    // Given - frontmatter with no mapping
    const text = "---\n# nothing yet\n---\nBody\n";

    // When/Then - nothing to mask
    expect(maskStamps({ text, token: TOKEN })).toStrictEqual({
      isOk: true,
      stamps: new Map(),
      text,
    });
  });

  test.each([
    {
      description: "a file with no frontmatter",
      reason: "no frontmatter block",
      text: "# Just Markdown\n",
    },
    {
      description: "frontmatter that isn't valid YAML",
      reason: expect.stringContaining("YAML") as unknown,
      text: "---\ntype: [Decision\n---\n",
    },
    {
      description: "a flow mapping",
      reason: "the frontmatter isn't a block mapping",
      text: "---\n{ type: Decision, status: draft }\n---\n",
    },
    {
      description: "frontmatter that's a list",
      reason: "the frontmatter isn't a block mapping",
      text: "---\n- status: draft\n---\n",
    },
    {
      description: "a stamp key after a tag",
      reason: "`status` doesn't start its line",
      text: "---\ntype: Decision\n!!str status: draft\n---\n",
    },
    {
      description: "a text that holds the token",
      reason: "the record holds the placeholder's token",
      text: `---\ntype: Decision\ntitle: ${TOKEN}\n---\n`,
    },
  ])("refuses $description", ({ reason, text }) => {
    // When/Then - why it can't mask
    expect(maskStamps({ text, token: TOKEN })).toMatchObject({
      isOk: false,
      reason,
    });
  });
});

describe("restoreStamps", () => {
  test("puts our stamps back, then the fields only they have", () => {
    // Given - a merge under one placeholder, from a re-stamp and a sign-off
    const text = `---\ntype: Decision\n# ${TOKEN} after "type"\r\n---\n`;

    // When - putting the stamps back
    const restored = restoreStamps({
      base: new Map(),
      ours: new Map([
        ["generated", { anchor: "type", text: "generated: { by: a/2 }" }],
        ["status", { anchor: "type", text: "status: draft" }],
      ]),
      text,
      theirs: new Map([
        ["status", { anchor: "type", text: "status: stable" }],
        ["verified", { anchor: "type", text: "verified: { by: human:b }" }],
      ]),
      token: TOKEN,
    });

    // Then - ours in its order, as written, then theirs, each before a CRLF
    expect(restored).toBe(
      "---\ntype: Decision\ngenerated: { by: a/2 }\r\nstatus: draft\r\nverified: { by: human:b }\r\n---\n"
    );
  });

  test("puts a field under their placeholder when ours is gone", () => {
    // Given - only their placeholder kept, and a field both sides have
    const text = `---\nname: T\n# ${TOKEN} after "name"\n# ${TOKEN} after "type"\n---\n`;

    // When - putting the stamps back
    const restored = restoreStamps({
      base: new Map(),
      ours: new Map([["status", { anchor: "title", text: "status: draft" }]]),
      text,
      theirs: new Map([["status", { anchor: "name", text: "status: stable" }]]),
      token: TOKEN,
    });

    // Then - our text under theirs, and the empty placeholder taken out
    expect(restored).toBe("---\nname: T\nstatus: draft\n---\n");
  });

  test("takes out a field the ancestor had and one side took out", () => {
    // Given - their reason, which our side took out
    const text = `---\n# ${TOKEN} after "type"\n---\n`;
    const reason = { anchor: "type", text: "x-okf-restamp-reason: why" };

    // When - putting the stamps back
    const restored = restoreStamps({
      base: new Map([["x-okf-restamp-reason", reason]]),
      ours: new Map([["status", { anchor: "type", text: "status: stable" }]]),
      text,
      theirs: new Map([["x-okf-restamp-reason", reason]]),
      token: TOKEN,
    });

    // Then - only our status
    expect(restored).toBe("---\nstatus: stable\n---\n");
  });

  test("puts back a verified one side took out, for its events to merge", () => {
    // Given - their sign-off and a new one, where our side revoked the
    // ancestor's
    const text = `---\n# ${TOKEN} after "type"\n---\n`;
    const old = "verified: { by: human:a, at: 2026-10-02T00:00:00Z }";
    const added = "verified: [{ by: human:a, at: 2026-10-02T00:00:00Z }, …]";

    // When - putting the stamps back
    const restored = restoreStamps({
      base: new Map([["verified", { anchor: "type", text: old }]]),
      ours: new Map(),
      text,
      theirs: new Map([["verified", { anchor: "type", text: added }]]),
      token: TOKEN,
    });

    // Then - their `verified`, which `mergeVerified` then prunes
    expect(restored).toBe(`---\n${added}\n---\n`);
  });

  test("puts a field with no placeholder of its own in the first kept", () => {
    // Given - their field's placeholder gone, and ours kept
    const text = `---\n# ${TOKEN} after "description"\n---\n`;

    // When - putting the stamps back
    const restored = restoreStamps({
      base: new Map(),
      ours: new Map([
        ["status", { anchor: "description", text: "status: stable" }],
      ]),
      text,
      theirs: new Map([
        ["verified", { anchor: "title", text: "verified: { by: human:b }" }],
      ]),
      token: TOKEN,
    });

    // Then - both, under ours
    expect(restored).toBe(
      "---\nstatus: stable\nverified: { by: human:b }\n---\n"
    );
  });

  test("refuses a field when the merge kept no placeholder", () => {
    // Given - a merge with every placeholder gone
    const text = "---\ntype: Decision\n---\n";

    // When/Then - no record
    expect(
      restoreStamps({
        base: new Map(),
        ours: new Map(),
        text,
        theirs: new Map([
          ["verified", { anchor: "type", text: "verified: { by: human:b }" }],
        ]),
        token: TOKEN,
      })
    ).toBeUndefined();
  });
});
