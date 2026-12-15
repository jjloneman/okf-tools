import { chmodSync } from "node:fs";
import path from "node:path";
import { assert, describe, expect, test } from "vitest";

import { useClock, useOutput } from "#test/output";
import { DRAFT_RECORD, readTier, STAMP_AT, STAMP_BY } from "#test/records";
import { isRoot, record, useTestRepo, verifiedRecord } from "#test/repo";

import type { DeprecateOptions } from "./options/deprecate.ts";
import type { BundleContext } from "./run-context.ts";

import { runDeprecate } from "./deprecate.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { verifyRecord } from "./frontmatter/edit.ts";
import { readRecordSummary } from "./frontmatter/read.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each run prints, emptied before each test, and their output. */
const { errors, infos, output } = useOutput();

useClock(STAMP_AT);

/** The draft, deprecated now by `STAMP_BY`. */
const DEPRECATED = record([
  "type: Decision",
  "status: deprecated",
  `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
]);

/** A fabricated record whose `status` is a list, which deprecate refuses. */
const REFUSED = record(["type: Decision", "status: [stable]"]);

/** Run `okf deprecate` over two bundles, from `cwd` (the repo root). */
function deprecate(
  options: Partial<
    {
      /** The directory the command runs from. @example "/repo" */
      cwd: string;
    } & DeprecateOptions
  > = {}
): number {
  const { cwd = repo.root, ...overrides } = options;
  const context: BundleContext = {
    bundleDirs: ["docs/decisions", "docs/references"],
    cwd,
    excludeGlobs: [],
    output,
    repoRoot: repo.root,
  };

  return runDeprecate({
    context,
    options: {
      bundles: [],
      by: STAMP_BY,
      isDryRun: false,
      recordPaths: ["docs/decisions/a.md"],
      supersededBy: undefined,
      ...overrides,
    },
  });
}

describe("runDeprecate", () => {
  test("deprecates each record, and says so", () => {
    // Given - a draft and a signed-off record
    repo.write("docs/decisions/a.md", DRAFT_RECORD);

    repo.write(
      "docs/decisions/b.md",
      verifiedRecord({ by: "human:jjloneman", title: "B" })
    );

    // When - deprecating both
    const code = deprecate({
      recordPaths: ["docs/decisions/a.md", "docs/decisions/b.md"],
    });

    // Then - both deprecated and re-stamped, the sign-off kept
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      "Deprecated docs/decisions/a.md.",
      "Deprecated docs/decisions/b.md.",
    ]);

    expect(repo.read("docs/decisions/a.md")).toBe(DEPRECATED);

    expect(repo.read("docs/decisions/b.md")).toBe(
      record([
        "type: Decision",
        'title: "B"',
        "status: deprecated",
        `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
        "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
      ])
    );
  });

  test("re-stamps past a sign-off made in the same second, which a later one covers", () => {
    // Given - a record signed off in the second it's deprecated in, and one
    // signed off before
    repo.write(
      "docs/decisions/a.md",
      verifiedRecord({ by: "human:jjloneman", title: "A" }).replace(
        "2026-10-02T13:30:00Z",
        STAMP_AT
      )
    );

    repo.write(
      "docs/decisions/b.md",
      verifiedRecord({ by: "human:jjloneman", title: "B" })
    );

    // When - deprecating both
    const code = deprecate({
      recordPaths: ["docs/decisions/a.md", "docs/decisions/b.md"],
    });

    // Then - only the first takes milliseconds, so its sign-off is history
    expect(code).toBe(EXIT_CODES.ok);

    const text = repo.read("docs/decisions/a.md");
    const summary = readRecordSummary({ text, verifiedBy: "human:jjloneman" });

    expect(summary).toMatchObject({
      generatedAt: "2026-11-25T10:00:00.001Z",
      status: "deprecated",
      verifiedAt: STAMP_AT,
    });

    expect(readTier(text)).toBe("unverified");

    expect(repo.read("docs/decisions/b.md")).toContain(
      `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`
    );

    // When - signing it off again in that same second
    const signed = verifyRecord({
      at: STAMP_AT,
      text,
      verifiedBy: "human:jjloneman",
    });

    // Then - the new sign-off is current
    assert(signed.isOk);
    expect(readTier(signed.text)).toBe("human-reviewed");
  });

  test("names the replacement from the bundle root", () => {
    // Given - a draft, and the record that replaces it in a subfolder
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    repo.write("docs/decisions/new/b.md", DRAFT_RECORD);

    // When - deprecating it from the bundle, naming the replacement
    const code = deprecate({
      cwd: path.join(repo.root, "docs/decisions"),
      recordPaths: ["a.md"],
      supersededBy: "new/b.md",
    });

    // Then - deprecated, with superseded_by after its status
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos).toStrictEqual([
      "Deprecated docs/decisions/a.md, superseded by /new/b.md.",
    ]);

    expect(repo.read("docs/decisions/a.md")).toBe(
      record([
        "type: Decision",
        "status: deprecated",
        "superseded_by: /new/b.md",
        `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
      ])
    );
  });

  test("percent-encodes a space in the replacement's path", () => {
    // Given - a draft, and a replacement whose folder holds a space
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    repo.write("docs/decisions/new dir/b.md", DRAFT_RECORD);

    // When - deprecating it
    const code = deprecate({
      cwd: path.join(repo.root, "docs/decisions"),
      recordPaths: ["a.md"],
      supersededBy: "new dir/b.md",
    });

    // Then - a path, not a scope descriptor (§6)
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("docs/decisions/a.md")).toContain(
      "superseded_by: /new%20dir/b.md\n"
    );
  });

  test.each([
    {
      description: "a replacement that isn't a record",
      reason:
        "--superseded-by: docs/decisions/index.md isn't a record in docs/decisions, docs/references.",
      supersededBy: "docs/decisions/index.md",
    },
    {
      description: "a replacement with no frontmatter",
      reason:
        "--superseded-by: docs/decisions/notes.md has no frontmatter block, so it isn't a record (§3.2).",
      supersededBy: "docs/decisions/notes.md",
    },
    {
      description: "a replacement that's one of the records",
      reason: "docs/decisions/a.md can't supersede itself.",
      supersededBy: "docs/decisions/a.md",
    },
    {
      description: "a replacement in another bundle",
      reason:
        "docs/references/c.md isn't in the same bundle as every record it replaces.",
      supersededBy: "docs/references/c.md",
    },
  ])("refuses $description", ({ reason, supersededBy }) => {
    // Given - a draft in each bundle
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    repo.write("docs/references/c.md", DRAFT_RECORD);
    repo.write("docs/decisions/notes.md", "# Notes\n");

    // When - deprecating it with the replacement
    const code = deprecate({ supersededBy });

    // Then - refused, nothing written
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([reason]);
    expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);
  });

  test("writes nothing when any record refuses", () => {
    // Given - a draft, and a record deprecate refuses
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    repo.write("docs/decisions/b.md", REFUSED);

    // When - deprecating both
    const code = deprecate({
      recordPaths: ["docs/decisions/a.md", "docs/decisions/b.md"],
    });

    // Then - the refusal, and neither written
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "docs/decisions/b.md: `status` isn't a single value; edit the record by hand",
      "Nothing was written.",
    ]);

    expect(infos).toStrictEqual([]);
    expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);
    expect(repo.read("docs/decisions/b.md")).toBe(REFUSED);
  });

  test("refuses a file without frontmatter", () => {
    // Given - a Markdown file with no frontmatter block
    repo.write("docs/decisions/a.md", "# Notes\n");

    // When - deprecating it
    const code = deprecate();

    // Then - refused, the file as it was
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "docs/decisions/a.md has no frontmatter block, so it isn't a record (§3.2).",
      "Nothing was written.",
    ]);
  });

  test("refuses a path that isn't a record", () => {
    // When - deprecating an index
    const code = deprecate({ recordPaths: ["docs/decisions/index.md"] });

    // Then - refused
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "docs/decisions/index.md isn't a record in docs/decisions, docs/references.",
    ]);
  });

  test("refuses a --by that isn't an actor", () => {
    // Given - a draft
    repo.write("docs/decisions/a.md", DRAFT_RECORD);

    // When - deprecating it by a name with a space
    const code = deprecate({ by: "claude code" });

    // Then - refused, the record as it was
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      '"claude code" isn\'t an actor a record can hold, such as human:jjloneman.',
    ]);

    expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);
  });

  test.skipIf(isRoot)("says so when a record can't be written", () => {
    // Given - a draft no one can write
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    const filePath = path.join(repo.root, "docs/decisions/a.md");
    chmodSync(filePath, 0o444);

    try {
      // When - deprecating it
      const code = deprecate();

      // Then - why, and nothing changed
      expect(code).toBe(EXIT_CODES.failure);

      const record = String.raw`^Couldn't write docs\/decisions\/a\.md:`;
      const failure = String.raw` EACCES[^\n]*`;
      const outcome = String.raw`\nNo files changed\.$`;

      expect(errors).toStrictEqual([
        expect.stringMatching(
          new RegExp(String.raw`${record}${failure}${outcome}`, "u")
        ),
      ]);

      expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);
    } finally {
      chmodSync(filePath, 0o644);
    }
  });

  test("--dry-run prints the edit a real run makes, and writes nothing", () => {
    // Given - a draft and the record that replaces it
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    repo.write("docs/decisions/b.md", DRAFT_RECORD);

    // When - deprecating it as a dry run
    const code = deprecate({
      isDryRun: true,
      supersededBy: "docs/decisions/b.md",
    });

    // Then - the diff, what it would do, and the record as it was
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      [
        "--- a/docs/decisions/a.md",
        "+++ b/docs/decisions/a.md",
        "@@ -3,2 +3,3 @@",
        "-status: draft",
        "-generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
        "+status: deprecated",
        "+superseded_by: /b.md",
        `+generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
      ].join("\n"),
      "Would deprecate docs/decisions/a.md, superseded by /b.md.",
      "Dry run: nothing was written.",
    ]);

    expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);
  });
});
