import { describe, expect, test } from "vitest";

import { SIGNED_AT } from "#test/records";
import { VERIFIED_BY } from "#test/repo";

import {
  buildCommitMessage,
  type Candidate,
  currentTimestamp,
  describeState,
  needsSignOff,
  prepareEdits,
} from "./records.ts";

/** The bundles every commit-message test's records sit in. */
const BUNDLE_DIRS = [
  "docs/decisions",
  "docs/references",
  "one/decisions",
  "two/decisions",
  ".",
];

/** A fabricated candidate, with its summary fields overridable. */
function candidate(params: {
  /** The record's path in the repo. @example "docs/decisions/a.md" */
  filePath: string;

  /** The record's sign-off state. @example "verified" */
  state?: Candidate["state"];

  /** Summary fields to override. @example `{ status: "stable" }` */
  summary?: Partial<Candidate["summary"]>;

  /** The record's text. @example `"---\nstatus: draft\n---\n"` */
  text?: string | undefined;
}): Candidate {
  const {
    filePath,
    state = "unverified",
    summary,
    text = "---\nstatus: draft\n---\n",
  } = params;

  return {
    filePath,
    state,
    summary: {
      generatedAt: undefined,
      staleAfter: undefined,
      status: "draft",
      title: "A title",
      type: "Decision",
      verifiedAt: undefined,
      writtenStatus: "draft",
      ...summary,
    },
    text,
  };
}

describe("buildCommitMessage", () => {
  test("names the bundle and the type for one record", () => {
    // Given - one decision record
    const selected = [candidate({ filePath: "docs/decisions/a.md" })];

    // When/Then - a singular subject scoped to the bundle
    expect(buildCommitMessage({ bundleDirs: BUNDLE_DIRS, selected })).toBe(
      "docs(decisions): 📝 verify 1 decision record\n\n- A title (a.md)"
    );
  });

  test("falls back to okf across bundles and types, and to the file name", () => {
    // Given - two records in different bundles, of different types, one
    // untitled
    const selected = [
      candidate({ filePath: "docs/decisions/a.md" }),
      candidate({
        filePath: "docs/references/b.md",
        summary: { title: undefined, type: "Reference" },
      }),
    ];

    // When/Then - a plural, generic subject
    expect(buildCommitMessage({ bundleDirs: BUNDLE_DIRS, selected })).toBe(
      "docs(okf): 📝 verify 2 okf records\n\n- A title (a.md)\n- b.md (b.md)"
    );
  });
});

describe("buildCommitMessage scope", () => {
  test.each([
    {
      description: "a bundle at the repo root",
      filePaths: ["a.md"],
    },
    {
      description: "two bundles with the same folder name",
      filePaths: ["one/decisions/a.md", "two/decisions/b.md"],
    },
  ])("is okf for $description", ({ filePaths }) => {
    // Given - records in those bundles
    const selected = filePaths.map((filePath) => candidate({ filePath }));

    // When/Then - the generic scope
    expect(buildCommitMessage({ bundleDirs: BUNDLE_DIRS, selected })).toMatch(
      /^docs\(okf\): /u
    );
  });
});

describe("buildCommitMessage, given records in a bundle's folders", () => {
  test("scopes them to the bundle, not their folder", () => {
    // Given - one record in the bundle and one in a subfolder of it
    const selected = [
      candidate({ filePath: "docs/decisions/a.md" }),
      candidate({ filePath: "docs/decisions/api/b.md" }),
    ];

    // When/Then - the bundle's scope
    expect(buildCommitMessage({ bundleDirs: BUNDLE_DIRS, selected })).toMatch(
      /^docs\(decisions\): 📝 verify 2 decision records\n/u
    );
  });

  test("falls back to okf for a record in no bundle", () => {
    // Given - a record outside every bundle given
    const selected = [candidate({ filePath: "docs/decisions/a.md" })];

    // When/Then - the generic scope
    expect(
      buildCommitMessage({ bundleDirs: ["docs/references"], selected })
    ).toMatch(/^docs\(okf\): /u);
  });
});

describe("currentTimestamp", () => {
  test("is a UTC timestamp to the second", () => {
    // When/Then - no milliseconds, a Z suffix
    expect(currentTimestamp()).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u);
  });
});

describe("describeState", () => {
  test.each([
    {
      description: "a changed record",
      expected: "changed since you verified it",
      state: "changed",
      status: "stable",
    },
    {
      description: "an unverified draft",
      expected: "draft",
      state: "unverified",
      status: "draft",
    },
    {
      description: "a record with no status",
      expected: "no status",
      state: "unverified",
      status: undefined,
      text: "---\ntype: Decision\n---\n",
    },
    {
      description: "a record whose status is null",
      expected: "no status",
      state: "unverified",
      status: undefined,
      text: "---\nstatus: ~\n---\n",
    },
    {
      description: "a record with a status OKF doesn't define",
      expected: 'status "wip", which OKF doesn\'t define',
      state: "unverified",
      status: undefined,
      text: "---\nstatus: wip\n---\n",
    },
    {
      description: "a status that's a list",
      expected: 'status "[draft]", which OKF doesn\'t define',
      state: "unverified",
      status: undefined,
      text: "---\nstatus: [draft]\n---\n",
    },
    {
      description: "a status of several lines and a control code",
      expected: 'status "wip [31mred more", which OKF doesn\'t define',
      state: "unverified",
      status: undefined,
      text: '---\nstatus: "wip\\e[31mred\\nmore\\u202E\\n"\n---\n',
    },
    {
      description: "a verified record",
      expected: "already verified, unchanged",
      generatedAt: "2026-10-01T15:00:00Z",
      state: "verified",
      status: "stable",
    },
  ] as const)(
    "words $description",
    ({ expected, state, status, text, ...summary }) => {
      // When/Then - the hint
      expect(
        describeState(
          candidate({
            filePath: "a.md",
            state,
            summary: { ...summary, status },
            text,
          })
        )
      ).toBe(expected);
    }
  );
});

describe("needsSignOff", () => {
  test.each([
    { shouldSignOff: true, state: "changed" },
    { shouldSignOff: true, state: "unverified" },
    { shouldSignOff: false, state: "verified" },
  ] as const)(
    "is $shouldSignOff for a $state record",
    ({ shouldSignOff, state }) => {
      // When/Then - only a verified record is done
      expect(needsSignOff(candidate({ filePath: "a.md", state }))).toBe(
        shouldSignOff
      );
    }
  );
});

describe("prepareEdits", () => {
  test("returns every record's new text", () => {
    // Given - a draft
    const candidates = [candidate({ filePath: "docs/decisions/a.md" })];

    // When - preparing its edit
    const result = prepareEdits({
      at: SIGNED_AT,
      candidates,
      displayName: undefined,
      staleIn: undefined,
      style: "match",
      verifiedBy: VERIFIED_BY,
    });

    // Then - stable, with a verified entry
    expect(result).toStrictEqual({
      edits: [
        {
          filePath: "docs/decisions/a.md",
          originalText: "---\nstatus: draft\n---\n",
          text: `---\nstatus: stable\nverified: { by: "${VERIFIED_BY}", at: "${SIGNED_AT}" }\n---\n`,
        },
      ],
      failures: [],
    });
  });

  test("returns the accepted edits alongside the refusals", () => {
    // Given - a draft and a file with no frontmatter
    const candidates = [
      candidate({ filePath: "docs/decisions/a.md" }),
      candidate({
        filePath: "docs/decisions/b.md",
        text: "# No frontmatter\n",
      }),
    ];

    // When - preparing their edits
    const result = prepareEdits({
      at: SIGNED_AT,
      candidates,
      displayName: undefined,
      staleIn: undefined,
      style: "match",
      verifiedBy: VERIFIED_BY,
    });

    // Then - the draft's edit, and the refusal named
    expect(result.edits.map(({ filePath }) => filePath)).toStrictEqual([
      "docs/decisions/a.md",
    ]);

    expect(result.failures).toStrictEqual([
      expect.stringMatching(/^docs\/decisions\/b\.md: /u),
    ]);
  });

  test.each([
    { description: "days", expected: "2026-05-01T09:30:00Z", staleIn: "P90D" },
    {
      description: "a month, kept within February",
      expected: "2026-02-28T09:30:00Z",
      staleIn: "P1M",
    },
  ])(
    "adds stale_after $description after the sign-off",
    ({ expected, staleIn }) => {
      // Given - a draft
      const candidates = [candidate({ filePath: "docs/decisions/a.md" })];

      // When - preparing its edit to go stale after a while
      const result = prepareEdits({
        at: "2026-01-31T09:30:00+00:00",
        candidates,
        displayName: undefined,
        staleIn,
        style: "match",
        verifiedBy: VERIFIED_BY,
      });

      // Then - stable, signed off, with stale_after after the entry, in UTC
      expect(result.edits.map(({ text }) => text)).toStrictEqual([
        `---\nstatus: stable\nverified: { by: "${VERIFIED_BY}", at: "2026-01-31T09:30:00+00:00" }\nstale_after: ${expected}\n---\n`,
      ]);
    }
  );

  test("refuses a stale_after it can't overwrite", () => {
    // Given - a draft whose stale_after is a list
    const candidates = [
      candidate({
        filePath: "docs/decisions/a.md",
        text: "---\nstatus: draft\nstale_after: [a]\n---\n",
      }),
    ];

    // When - preparing its edit with --stale-in
    const result = prepareEdits({
      at: SIGNED_AT,
      candidates,
      displayName: undefined,
      staleIn: "P90D",
      style: "match",
      verifiedBy: VERIFIED_BY,
    });

    // Then - refused, saying why
    expect(result).toStrictEqual({
      edits: [],
      failures: [
        "docs/decisions/a.md: `stale_after` isn't a single value; edit the record by hand",
      ],
    });
  });
});
