import { describe, expect, test } from "vitest";

import { concept } from "#test/repo";

import type { DraftPolicy } from "./config.ts";
import type { DraftFacts } from "./draft-facts.ts";

import { buildCheckReport } from "./check-engine.ts";
import { type FileChange, readCheckedFile } from "./check-file.ts";
import { buildTrustRules } from "./trust-rules.ts";

/** A `generated` a month before the sign-offs below. */
const GENERATED =
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }";

/** A current sign-off by a person. */
const SIGNED = "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]";

/** Run `T001` over one record, `kb/a.md`, and keep each finding's facts. */
function findFacts(params: {
  /** The record as the base commit holds it. @example `concept([SIGNED])` */
  baseText?: string | undefined;

  /** The record's text. @example `concept(["status: draft"])` */
  text: string;
}): (DraftFacts | undefined)[] {
  const { baseText, text } = params;
  const report = buildCheckReport({
    bundles: [
      {
        bundleDir: "kb",
        files: [
          readCheckedFile({
            baseText,
            bundleDir: "kb",
            doesExist: () => true,
            filePath: "kb/a.md",
            text,
          }),
        ],
      },
    ],
    rules: buildTrustRules(undefined).filter(({ code }) => code === "T001"),
    skipped: [],
  });

  return report.findings.map(({ draft }) => draft);
}

/**
 * Run the trust rules over one record, `kb/a.md`, and keep one rule's
 * findings, each as `line: severity message`.
 */
function findHits(params: {
  /**
   * The record as the base commit holds it.
   *
   * @example `concept([GENERATED, SIGNED])`
   */
  baseText?: string | undefined;

  /**
   * The rule's code.
   *
   * @example "T001"
   */
  code: string;

  /**
   * The `okf.drafts` policy.
   *
   * @example "block"
   */
  drafts?: DraftPolicy | undefined;

  /**
   * Whether a change is the branch's own; uncommitted changes alone when
   * unset.
   *
   * @example `({ commit }) => commit?.hash === "b1"`
   */
  isOnBranch?: ((change: FileChange) => boolean) | undefined;

  /**
   * The changes git knows to a path; none when unset.
   *
   * @example `() => [{ at: 1790000000, commit: undefined }]`
   */
  readChanges?: ((filePath: string) => readonly FileChange[]) | undefined;

  /**
   * The record's text.
   *
   * @example `concept(["status: draft"])`
   */
  text: string;
}): string[] {
  const { baseText, code, drafts, isOnBranch, readChanges, text } = params;
  const report = buildCheckReport({
    bundles: [
      {
        bundleDir: "kb",
        files: [
          readCheckedFile({
            baseText,
            bundleDir: "kb",
            doesExist: () => true,
            filePath: "kb/a.md",
            isOnBranch,
            readChanges,
            text,
          }),
        ],
      },
    ],
    rules: buildTrustRules(drafts),
    skipped: [],
  });

  return report.findings
    .filter((finding) => finding.code === code)
    .map(({ line, message, severity, sources }) =>
      [
        `${String(line)}: ${severity} ${message}`,
        ...(sources ?? []).map(
          ({ path, resource }) => `${resource} -> ${path}`
        ),
      ].join("\n")
    );
}

describe("buildTrustRules", () => {
  test("lists each rule once, in code order", () => {
    // Given - the codes
    const codes = buildTrustRules(undefined).map((rule) => rule.code);

    // Then - unique and sorted
    expect(codes).toStrictEqual([...new Set(codes)].sort());
  });
});

describe("T001 draft", () => {
  const draft = concept(["status: draft"]);

  test.each([
    { drafts: undefined, expected: ["3: info"] },
    { drafts: "allow" as const, expected: [] },
    { drafts: "warn" as const, expected: ["3: warning"] },
    { drafts: "block" as const, expected: ["3: error"] },
  ])("reports a draft under okf.drafts $drafts", ({ drafts, expected }) => {
    // When/Then - the severity the policy gives it
    expect(
      findHits({ code: "T001", drafts, text: draft }).map((hit) =>
        hit.replace(/ the record.*/u, "")
      )
    ).toStrictEqual(expected);
  });

  test("carries no facts for a draft never signed off", () => {
    // When/Then - nothing to lay out but the draft itself
    expect(findFacts({ text: draft })).toStrictEqual([undefined]);
  });

  test("words the finding", () => {
    // When/Then - what it says
    expect(findHits({ code: "T001", text: draft })).toStrictEqual([
      "3: info the record's status is draft, so it doesn't count as signed off; okf verify signs it off",
    ]);
  });

  test.each([
    {
      description: "a draft with a current sign-off",
      text: concept(["status: draft", GENERATED, SIGNED]),
    },
    {
      description: "a draft whose only sign-off is ahead of the clock",
      text: concept([
        "status: draft",
        GENERATED,
        "verified: [{ by: human:a, at: 2999-01-01T00:00:00Z }]",
      ]),
    },
    {
      description: "a draft whose only sign-off is in SQL form",
      text: concept([
        "status: draft",
        GENERATED,
        'verified: [{ by: human:a, at: "2026-10-02 15:00:00" }]',
      ]),
    },
    {
      description: "a draft whose generated.at can't be read",
      text: concept([
        "status: draft",
        "generated: { by: claude-code/1.0, at: soon }",
        SIGNED,
      ]),
    },
    {
      description: "a draft whose sign-offs can't be read",
      text: concept([
        "status: draft",
        GENERATED,
        "verified: [{ by: human:a, at: { day: 1 } }, { by: human:b, at: soon }]",
      ]),
    },
  ])("words $description as a plain draft", ({ text }) => {
    // When/Then - the plain draft notice
    expect(findHits({ code: "T001", text })).toStrictEqual([
      "3: info the record's status is draft, so it doesn't count as signed off; okf verify signs it off",
    ]);
  });

  describe("a draft re-stamped since its sign-off", () => {
    const signed = concept(["status: stable", GENERATED, SIGNED]);
    const restamped = concept([
      "status: draft",
      "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
      "verified:",
      "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
      "  - { by: human:b, at: 2026-09-30T15:00:00Z }",
    ]);
    const outdated =
      "3: info the record was marked as changed at 2026-10-03T15:00:00Z, after human:a's sign-off at 2026-10-02T15:00:00Z, so that sign-off no longer covers the record (§5.3) and its status is back to draft";

    test("passes over a sign-off in SQL form for the latest one it can read", () => {
      // Given - the latest sign-off in SQL form, which §5 can't read
      const text = restamped.replace(
        "at: 2026-10-02T15:00:00Z",
        'at: "2026-10-02 15:00:00"'
      );

      // When/Then - it names the older sign-off it can read
      expect(findHits({ code: "T001", text })).toStrictEqual([
        "3: info the record was marked as changed at 2026-10-03T15:00:00Z, after human:b's sign-off at 2026-09-30T15:00:00Z, so that sign-off no longer covers the record (§5.3) and its status is back to draft; okf verify signs it off again",
      ]);
    });

    test.each([
      {
        baseText: `${signed}\nA paragraph.\n`,
        change: "text" as const,
        description: "its text changed since the base branch",
      },
      {
        baseText: signed,
        change: "frontmatter" as const,
        description: "only its frontmatter changed",
      },
    ])("carries the facts when $description", ({ baseText, change }) => {
      // Given - the record re-stamped with a reason
      const text = restamped.replace(
        "verified:",
        "x-okf-restamp-reason: the API it describes moved\nverified:"
      );

      // When/Then - each fact on its own, for the review comment
      expect(findFacts({ baseText, text })).toStrictEqual([
        {
          change,
          changedAt: "2026-10-03T15:00:00Z",
          changedBy: "claude-code/1.0",
          reason: "the API it describes moved",
          signedOffAt: "2026-10-02T15:00:00Z",
          signedOffBy: "human:a",
        },
      ]);
    });

    test("carries only what it can read, without a base copy", () => {
      // Given - a re-stamp whose by isn't a single value, and no base copy
      const text = restamped.replace(
        "by: claude-code/1.0, ",
        "by: [claude-code/1.0], "
      );

      // When/Then - the two times and the signer alone
      expect(findFacts({ text })).toStrictEqual([
        {
          changedAt: "2026-10-03T15:00:00Z",
          signedOffAt: "2026-10-02T15:00:00Z",
          signedOffBy: "human:a",
        },
      ]);
    });

    test.each([
      {
        baseText: signed,
        description: "its text changed since the base branch",
        expected: `${outdated}; its text changed since the base branch; okf verify signs it off again`,
        text: `${restamped}\nA new paragraph.\n`,
      },
      {
        baseText: signed,
        description: "only its frontmatter changed",
        expected: `${outdated}; its text is the same as on the base branch, and only its frontmatter differs; okf verify signs it off again`,
        text: restamped,
      },
      {
        baseText: undefined,
        description: "the base has no copy to compare",
        expected: `${outdated}; okf verify signs it off again`,
        text: restamped,
      },
      {
        baseText: signed,
        description: "a re-stamp said why",
        expected: `${outdated}; its text is the same as on the base branch, and only its frontmatter differs; it was re-stamped because "the API it describes moved"; okf verify signs it off again`,
        text: restamped.replace(
          "verified:",
          "x-okf-restamp-reason: the API it describes moved\nverified:"
        ),
      },
      {
        baseText: undefined,
        description: "a reason is empty",
        expected: `${outdated}; okf verify signs it off again`,
        text: restamped.replace(
          "verified:",
          "x-okf-restamp-reason:\nverified:"
        ),
      },
    ])("names the last sign-off when $description", (row) => {
      // When/Then - one notice that says why
      expect(
        findHits({ baseText: row.baseText, code: "T001", text: row.text })
      ).toStrictEqual([row.expected]);
    });

    describe("whose text is the same as on the base branch", () => {
      const same = `${outdated}; its text is the same as on the base branch, and`;

      /** The re-stamped record, citing each resource in `sources`. */
      function citing(resources: readonly string[]): string {
        return concept([
          "status: draft",
          "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
          SIGNED,
          "sources:",
          ...resources.map(
            (resource, index) =>
              `  - { id: s${String(index)}, resource: ${resource} }`
          ),
        ]);
      }

      /** A commit, `base` on the base branch and the others on this one. */
      function commitTo(hash: string): FileChange {
        return { at: 1_790_000_000, commit: { hash, shortHash: hash } };
      }

      /**
       * The changes to each path from the repo root: `src/a.ts` and
       * `src/d.ts` in a branch commit, `src/b.ts` uncommitted, and
       * `src/old.ts` on the base only.
       */
      const CHANGES = new Map<string, readonly FileChange[]>([
        ["src/a.ts", [commitTo("branch"), commitTo("base")]],
        ["src/b.ts", [{ at: 1_790_000_000, commit: undefined }]],
        ["src/d.ts", [commitTo("other")]],
        ["src/old.ts", [commitTo("base")]],
      ]);

      test.each([
        {
          description: "one cited source changed in a branch commit",
          expected: `${same} its source ../src/a.ts changed on this branch, so check the record still holds against it; okf verify signs it off again\n../src/a.ts -> src/a.ts`,
          resources: ["../src/a.ts", "../src/old.ts", "https://example.com/a"],
        },
        {
          description: "two cited sources changed, one uncommitted",
          expected: `${same} its sources ../src/b.ts and ../src/a.ts changed on this branch, so check the record still holds against them; okf verify signs it off again\n../src/b.ts -> src/b.ts\n../src/a.ts -> src/a.ts`,
          resources: ["../src/b.ts", "../src/a.ts", "../src/b.ts#L5"],
        },
        {
          description: "three cited sources changed",
          expected: `${same} its sources ../src/a.ts, ../src/b.ts, and ../src/d.ts changed on this branch, so check the record still holds against them; okf verify signs it off again\n../src/a.ts -> src/a.ts\n../src/b.ts -> src/b.ts\n../src/d.ts -> src/d.ts`,
          resources: ["../src/a.ts", "../src/b.ts", "../src/d.ts"],
        },
        {
          description: "no cited source changed on the branch",
          expected: `${same} only its frontmatter differs; okf verify signs it off again`,
          resources: ["../src/old.ts", "../src/c.ts"],
        },
      ])("names them when $description", ({ expected, resources }) => {
        // Given - the record as the base held it, signed off
        const text = citing(resources);
        const baseText = text
          .replace("status: draft", "status: stable")
          .replace("2026-10-03T15:00:00Z", "2026-10-01T15:00:00Z");

        // When/Then - the files the branch changed, each named once, and
        // carried with the finding
        expect(
          findHits({
            baseText,
            code: "T001",
            isOnBranch: ({ commit }) => commit?.hash !== "base",
            readChanges: (filePath) => CHANGES.get(filePath) ?? [],
            text,
          })
        ).toStrictEqual([expected]);
      });

      test("names an uncommitted change by default", () => {
        // Given - a cited source with uncommitted changes, and no branch test
        const text = citing(["../src/b.ts"]);

        // When/Then - it counts as the branch's
        expect(
          findHits({
            baseText: text.replace("status: draft", "status: stable"),
            code: "T001",
            readChanges: (filePath) => CHANGES.get(filePath) ?? [],
            text,
          })
        ).toStrictEqual([
          `${same} its source ../src/b.ts changed on this branch, so check the record still holds against it; okf verify signs it off again\n../src/b.ts -> src/b.ts`,
        ]);
      });
    });
  });

  test.each([
    { description: "a stable record", text: concept(["status: stable"]) },
    { description: "a file that isn't a concept", text: "# Notes\n" },
  ])("passes $description", ({ text }) => {
    // When/Then - nothing
    expect(findHits({ code: "T001", text })).toStrictEqual([]);
  });
});

describe("T002 verified-draft", () => {
  test("warns about a draft with a current sign-off", () => {
    // Given - a draft whose sign-off came after its generation
    const text = concept(["status: draft", GENERATED, SIGNED]);

    // When/Then - the warning, on the status line
    expect(findHits({ code: "T002", text })).toStrictEqual([
      "3: warning status is draft, but human:a's sign-off at 2026-10-02T15:00:00Z is current; okf verify sets it stable, or re-stamp generated with okf touch if it changed",
    ]);
  });

  test.each([
    {
      description: "a draft whose sign-off is older than generated.at",
      text: concept([
        "status: draft",
        "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
        SIGNED,
      ]),
    },
    {
      description: "a stable record with a current sign-off",
      text: concept(["status: stable", GENERATED, SIGNED]),
    },
  ])("passes $description", ({ text }) => {
    // When/Then - nothing
    expect(findHits({ code: "T002", text })).toStrictEqual([]);
  });
});

describe("T003 generated-ahead", () => {
  test("warns about a generated.at later than now", () => {
    // Given - a generation time far in the future
    const text = concept([
      "generated: { by: claude-code/1.0, at: 2999-01-01T00:00:00Z }",
    ]);

    // When/Then - the warning, on the generated line
    expect(findHits({ code: "T003", text })).toStrictEqual([
      "3: warning generated.at 2999-01-01T00:00:00Z is later than now, so no sign-off made before then can be current; write the time it was generated, in UTC",
    ]);
  });

  test.each([
    { description: "a generated.at in the past", text: concept([GENERATED]) },
    { description: "no generated", text: concept([]) },
  ])("passes $description", ({ text }) => {
    // When/Then - nothing
    expect(findHits({ code: "T003", text })).toStrictEqual([]);
  });
});

describe("T004 verified-ahead", () => {
  test("warns about each sign-off later than now", () => {
    // Given - one sign-off in the past and one far in the future
    const text = concept([
      GENERATED,
      "verified:",
      "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
      "  - { by: human:b, at: 2999-01-01T00:00:00Z }",
      "  - { by: human:c }",
    ]);

    // When/Then - the future one alone
    expect(findHits({ code: "T004", text })).toStrictEqual([
      "6: warning human:b's sign-off at 2999-01-01T00:00:00Z is later than now, so it would hide every change made before then; sign the record off again",
    ]);
  });
});

describe("T005 self-verified", () => {
  test("warns about a current sign-off by the record's own generator", () => {
    // Given - a person who wrote the record and signed it off, and an older
    // sign-off of their own that no longer counts
    const text = concept([
      "generated: { by: human:a, at: 2026-10-01T15:00:00Z }",
      "verified:",
      "  - { by: human:a, at: 2026-09-01T15:00:00Z }",
      "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
      "  - { by: human:b, at: 2026-10-02T15:00:00Z }",
    ]);

    // When/Then - the current one alone
    expect(findHits({ code: "T005", text })).toStrictEqual([
      "6: warning human:a both generated the record and signed it off, so no one else has checked it",
    ]);
  });

  test("passes a record someone else signed off", () => {
    // When/Then - nothing
    expect(
      findHits({ code: "T005", text: concept([GENERATED, SIGNED]) })
    ).toStrictEqual([]);
  });

  test("matches the generator however its accent is typed", () => {
    // Given - the generator's accent as two characters, the sign-off's as one
    const decomposed = `human:Jose${String.fromCodePoint(0x3_01)}`;
    const text = concept([
      `generated: { by: "${decomposed}", at: 2026-10-01T15:00:00Z }`,
      'verified: { by: "human:José", at: 2026-10-02T15:00:00Z }',
    ]);

    // When/Then - the same actor
    expect(findHits({ code: "T005", text })).toStrictEqual([
      "4: warning human:José both generated the record and signed it off, so no one else has checked it",
    ]);
  });
});

describe("T006 unstamped-change", () => {
  const signed = concept(["status: stable", GENERATED, SIGNED]);
  const edited = `${signed}\nA new paragraph.\n`;

  test("fails a body changed since the base under the base's sign-off", () => {
    // When/Then - the error, on the generated line
    expect(
      findHits({ baseText: signed, code: "T006", text: edited })
    ).toStrictEqual([
      "4: error the body changed since the base branch beyond formatting, whitespace and link repair, but human:a's sign-off at 2026-10-02T15:00:00Z, from before the change, still counts; re-stamp generated with okf touch, and sign it off again",
    ]);
  });

  test("passes a body changed since a base copy whose frontmatter doesn't parse", () => {
    // Given - a base copy whose frontmatter is broken YAML
    const base = "---\ntype: [\n---\n\nThe old body.\n";

    // When/Then - no sign-off the base held, so nothing to report
    expect(
      findHits({ baseText: base, code: "T006", text: edited })
    ).toStrictEqual([]);
  });

  test("fails a sign-off the base holds with its accent typed another way", () => {
    // Given - the base's sign-off decomposed, the head's composed
    const decomposed = `human:Jose${String.fromCodePoint(0x3_01)}`;
    const base = concept([
      "status: stable",
      GENERATED,
      `verified: { by: "${decomposed}", at: 2026-10-02T15:00:00Z }`,
    ]);
    const text = `${concept([
      "status: stable",
      GENERATED,
      'verified: { by: "human:José", at: 2026-10-02T15:00:00Z }',
    ])}\nA new paragraph.\n`;

    // When/Then - the same sign-off, still counting
    expect(findHits({ baseText: base, code: "T006", text })).toStrictEqual([
      "4: error the body changed since the base branch beyond formatting, whitespace and link repair, but human:José's sign-off at 2026-10-02T15:00:00Z, from before the change, still counts; re-stamp generated with okf touch, and sign it off again",
    ]);
  });

  test("fails a change whose generated was removed, leaving the sign-off current", () => {
    // Given - the edit drops generated, so every sign-off counts again
    const text = `${concept(["status: stable", SIGNED])}\nA new paragraph.\n`;

    // When/Then - the error, on the first line
    expect(findHits({ baseText: signed, code: "T006", text })).toStrictEqual([
      "1: error the body changed since the base branch beyond formatting, whitespace and link repair, but human:a's sign-off at 2026-10-02T15:00:00Z, from before the change, still counts; re-stamp generated with okf touch, and sign it off again",
    ]);
  });

  test.each([
    {
      baseText: undefined,
      description: "a record the base doesn't hold",
      text: edited,
    },
    {
      baseText: signed.replaceAll("\n", "\r\n"),
      description: "a body that changed only in its line breaks",
      text: signed,
    },
    {
      baseText: `${signed}\nSee [the record](a.md), as #10 says.\n`,
      description: "a link repaired and an issue linked, under the sign-off",
      text: `${signed}\nSee [the record](sub/a.md), as\n[#10] says.\n\n[#10]: https://github.com/o/r/issues/10\n`,
    },
    {
      baseText: concept(["status: stable", "tags: [cli]", GENERATED, SIGNED]),
      description: "a change to tags alone, which keeps generated",
      text: concept([
        "status: stable",
        "tags:",
        "  - cache",
        "  - cli",
        GENERATED,
        SIGNED,
      ]),
    },
    {
      baseText: signed,
      description: "a change re-stamped with a new generated.at",
      text: concept([
        "status: draft",
        "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
        SIGNED,
      ]).concat("\nA new paragraph.\n"),
    },
    {
      baseText: concept([
        "status: stable",
        GENERATED,
        "verified:",
        "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
        "  - { by: human:a, at: 2026-10-03T15:00:00Z }",
      ]),
      description: "a change its signer signed off again on the branch",
      text: `${concept([
        "status: stable",
        GENERATED,
        "verified:",
        "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
        "  - { by: human:a, at: 2026-10-04T15:00:00Z }",
      ])}\nA new paragraph.\n`,
    },
    {
      baseText: concept(["status: draft", GENERATED]),
      description: "a change signed off on the branch",
      text: `${signed}\nA new paragraph.\n`,
    },
    {
      baseText: concept(["status: draft", GENERATED]),
      description: "a change no one has signed off",
      text: `${concept(["status: draft", GENERATED])}\nA new paragraph.\n`,
    },
  ])("passes $description", ({ baseText, text }) => {
    // When/Then - nothing
    expect(findHits({ baseText, code: "T006", text })).toStrictEqual([]);
  });
});
