import { describe, expect, test } from "vitest";

import { SECOND_SIGNER } from "#test/dashboard";
import { checkFiles } from "#test/house-rules";
import { concept, record, VERIFIED_BY } from "#test/records";

import { buildCheckReport } from "./check-engine.ts";
import { readCheckedFile } from "./check-file.ts";
import { listCheckRules } from "./check.ts";

/** When the records are generated. */
const GENERATED =
  "generated: { by: claude-code/1.0, at: 2026-10-01T10:00:00Z }";

/** When an edit after the sign-off generates one again. */
const REGENERATED =
  "generated: { by: claude-code/1.0, at: 2026-10-05T10:00:00Z }";

/** The start of a message for a record edited since its sign-off. */
const CHANGED =
  "the record changed after it was signed off, so no sign-off covers it";

/** The start of a message for a record no signer signed off. */
const NEVER =
  "no signer the okf config's verifiedBy or signers names has signed the record off";

/** What a message says of a `stable` record. */
const IS_STABLE =
  "but its status is stable, so it isn't listed as waiting for a sign-off";

/** What a message says of a record whose `status` OKF doesn't define. */
const IS_UNDEFINED =
  "but its status is \"published\", which OKF doesn't define (§5.4), so it isn't listed as waiting for a sign-off";

/** What a message says of a record with no `status`. */
const HAS_NONE =
  "but it has no status, which OKF reads as stable (§5.4), so it isn't listed as waiting for a sign-off";

/** How a message says to draft a record a command can re-stamp. */
const TOUCH = "run okf touch --draft";

/** How a message says to draft a record nobody edited. */
const BY_HAND =
  "write `status: draft` by hand, so generated still says who wrote the text and when";

/** How a message says to draft a record whose new status needs a re-stamp. */
const BY_HAND_THEN_TOUCH = "write `status: draft` by hand, then run okf touch";

/** A `verified` line holding one sign-off. */
function signedBy(actor: string, at = "2026-10-02T10:00:00Z"): string {
  return `verified: { by: ${actor}, at: ${at} }`;
}

describe("H018 unsigned-not-draft", () => {
  test.each([
    {
      description: "an edited record left stable",
      line: 3,
      message: `${CHANGED}, ${IS_STABLE}; ${TOUCH}`,
      text: concept(["status: stable", REGENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "an edited record with no status",
      line: 1,
      message: `${CHANGED}, ${HAS_NONE}; ${TOUCH}`,
      text: concept([REGENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "an edited record with an empty status",
      line: 3,
      message: `${CHANGED}, ${HAS_NONE}; ${TOUCH}`,
      text: concept(["status:", REGENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "an edited record whose status is an empty list",
      line: 3,
      message: `${CHANGED}, ${HAS_NONE}; ${TOUCH}`,
      text: concept(["status: []", REGENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "a new record written as stable",
      line: 3,
      message: `${NEVER}, ${IS_STABLE}; ${BY_HAND}`,
      text: concept(["status: stable", GENERATED]),
    },
    {
      description: "a new record with no status",
      line: 1,
      message: `${NEVER}, ${HAS_NONE}; ${BY_HAND}`,
      text: concept([GENERATED]),
    },
    {
      description: "a record only an actor the config doesn't name signed",
      line: 3,
      message: `${NEVER}, ${IS_STABLE}; ${BY_HAND}`,
      text: concept(["status: stable", GENERATED, signedBy("nightly/1.0")]),
    },
    {
      description: "a sign-off ahead of the clock",
      line: 3,
      message: `the record's sign-off is dated later than now, so it doesn't count, ${IS_STABLE}; ${BY_HAND}`,
      text: concept([
        "status: stable",
        GENERATED,
        signedBy(VERIFIED_BY, "2999-01-01T00:00:00Z"),
      ]),
    },
    {
      description: "a generated.at ahead of the clock",
      line: 3,
      message: `generated.at is later than now, so no sign-off covers the record, ${IS_STABLE}; ${TOUCH}`,
      text: concept([
        "status: stable",
        "generated: { by: claude-code/1.0, at: 2999-01-01T00:00:00Z }",
        signedBy(VERIFIED_BY),
      ]),
    },
    {
      description: "a sign-off whose time can't be read",
      line: 3,
      message: `the time of the record's sign-off can't be read, so it doesn't count, ${IS_STABLE}; ${BY_HAND}`,
      text: concept([
        "status: stable",
        GENERATED,
        signedBy(VERIFIED_BY, "yesterday"),
      ]),
    },
    {
      description: "an edited record whose status OKF doesn't define",
      line: 3,
      message: `${CHANGED}, ${IS_UNDEFINED}; ${BY_HAND_THEN_TOUCH}`,
      text: concept(["status: published", REGENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "a record never signed off whose status OKF doesn't define",
      line: 3,
      message: `${NEVER}, ${IS_UNDEFINED}; ${BY_HAND}`,
      text: concept(["status: published", GENERATED]),
    },
    {
      description:
        "a status OKF doesn't define beside another actor's sign-off",
      line: 3,
      message: `${NEVER}, ${IS_UNDEFINED}; ${BY_HAND_THEN_TOUCH}`,
      text: concept(["status: published", GENERATED, signedBy("nightly/1.0")]),
    },
  ])("reports $description, at its level", ({ line, message, text }) => {
    // When - checking it at each level, and with the rule off
    const [error, warning, off] = (["error", "warn", undefined] as const).map(
      (level) =>
        checkFiles({
          files: { "kb/a.md": text },
          rules: level === undefined ? {} : { "unsigned-not-draft": level },
          signers: [VERIFIED_BY],
        }).findings
    );

    // Then - one finding, as loud as the level, and none when off
    const finding = {
      code: "H018",
      line,
      message,
      path: "kb/a.md",
      rule: "unsigned-not-draft",
    };

    expect(error).toStrictEqual([{ ...finding, severity: "error" }]);
    expect(warning).toStrictEqual([{ ...finding, severity: "warning" }]);
    expect(off).toStrictEqual([]);
  });

  test.each([
    {
      description: "an edited draft",
      text: concept(["status: draft", REGENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "a draft never signed off",
      text: concept(["status: draft", GENERATED]),
    },
    {
      description: "a deprecated record",
      text: concept(["status: deprecated", GENERATED]),
    },
    {
      description: "a signed-off record",
      text: concept(["status: stable", GENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "a signed-off record with no status",
      text: concept([GENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "a signed-off record with a status OKF doesn't define",
      text: concept(["status: published", GENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "a record the second signer signed off",
      text: concept(["status: stable", GENERATED, signedBy(SECOND_SIGNER)]),
    },
    {
      description: "a signed-off record past its stale_after",
      text: concept([
        "status: stable",
        "stale_after: 2026-10-03T00:00:00Z",
        GENERATED,
        signedBy(VERIFIED_BY),
      ]),
    },
    {
      description: "a signed-off record whose generated.at can't be read",
      text: concept([
        "status: stable",
        "generated: { by: claude-code/1.0, at: yesterday }",
        signedBy(VERIFIED_BY),
      ]),
    },
    {
      description: "a file with no type, which isn't a record",
      text: record(["status: stable", GENERATED]),
    },
  ])("passes $description", ({ text }) => {
    // When - checking it for two signers
    const report = checkFiles({
      files: { "kb/a.md": text },
      rules: { "unsigned-not-draft": "error" },
      signers: [VERIFIED_BY, SECOND_SIGNER],
    });

    // Then - nothing found
    expect(report.findings).toStrictEqual([]);
  });

  test.each([
    {
      description: "an index.md",
      filePath: "kb/index.md",
      text: concept(["status: stable", GENERATED]),
    },
    {
      description: "a file whose frontmatter isn't valid YAML",
      filePath: "kb/a.md",
      text: concept(["status: [stable", GENERATED]),
    },
  ])("finds nothing in $description", ({ filePath, text }) => {
    // When - checking a file that isn't a record it can read
    const report = checkFiles({
      files: { [filePath]: text },
      rules: { "unsigned-not-draft": "error" },
      signers: [VERIFIED_BY],
    });

    // Then - nothing found
    expect(report.findings).toStrictEqual([]);
  });

  test("finds nothing when the config names no signer", () => {
    // When - checking a record nobody signed off, for no one
    const report = checkFiles({
      files: { "kb/a.md": concept(["status: stable", GENERATED]) },
      rules: { "unsigned-not-draft": "error" },
    });

    // Then - nothing found
    expect(report.findings).toStrictEqual([]);
  });
});

describe("I204 beside H018", () => {
  /** List the codes `okf check` reports for a record, trust rules included. */
  function listCodes(params: {
    /** Whether `unsigned-not-draft` is on. @example true */
    isOn: boolean;

    /** The record. @example `concept(["status: stable"])` */
    text: string;
  }): string[] {
    const { isOn, text } = params;

    return buildCheckReport({
      bundles: [
        {
          bundleDir: "kb",
          files: [
            readCheckedFile({
              bundleDir: "kb",
              doesExist: () => true,
              filePath: "kb/a.md",
              text,
            }),
          ],
        },
      ],
      rules: listCheckRules({
        drafts: undefined,
        findIndex: () => undefined,
        houseRules: isOn ? { "unsigned-not-draft": "error" } : {},
        signers: [VERIFIED_BY],
      }),
      skipped: [],
    })
      .findings.map(({ code }) => code)
      .filter((code) => code === "I204" || code === "H018");
  }

  test.each([
    {
      description: "a record H018 reports",
      off: ["I204"],
      on: ["H018"],
      text: concept(["status: stable", REGENERATED, signedBy(VERIFIED_BY)]),
    },
    {
      description: "a deprecated record, which H018 passes",
      off: ["I204"],
      on: ["I204"],
      text: concept(["status: deprecated", REGENERATED, signedBy(VERIFIED_BY)]),
    },
  ])("gives one finding for $description", ({ off, on, text }) => {
    // When/Then - the house rule's in place of I204's, only where it has one
    expect(listCodes({ isOn: true, text })).toStrictEqual(on);
    expect(listCodes({ isOn: false, text })).toStrictEqual(off);
  });
});
