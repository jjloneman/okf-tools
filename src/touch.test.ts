import { chmodSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";
import { assert, describe, expect, test } from "vitest";

import { useClock, useOutput } from "#test/output";
import { DRAFT_RECORD, readTier, STAMP_AT, STAMP_BY } from "#test/records";
import { isRoot, record, useTestRepo, verifiedRecord } from "#test/repo";

import type { TouchOptions } from "./options/touch.ts";
import type { BundleContext } from "./run-context.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { verifyRecord } from "./frontmatter/edit.ts";
import { readRecordSummary } from "./frontmatter/read.ts";
import { runTouch } from "./touch.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each run prints, emptied before each test, and their output. */
const { errors, infos, output } = useOutput();

useClock(STAMP_AT);

/** A fabricated record whose `generated` is a list, which touch refuses. */
const REFUSED = record(["type: Decision", "generated: [claude-code/2.1.316]"]);

/** Run `okf touch` over `docs/decisions`, from the repo root. */
function touch(options: Partial<TouchOptions> = {}): number {
  const context: BundleContext = {
    bundleDirs: ["docs/decisions"],
    cwd: repo.root,
    excludeGlobs: [],
    output,
    repoRoot: repo.root,
  };

  return runTouch({
    context,
    options: {
      bundles: [],
      by: STAMP_BY,
      isDryRun: false,
      recordPaths: ["docs/decisions/a.md"],
      shouldDraft: false,
      ...options,
    },
  });
}

describe("runTouch", () => {
  test("re-stamps each record's generated, and says so", () => {
    // Given - a draft and a signed-off record
    repo.write("docs/decisions/a.md", DRAFT_RECORD);

    repo.write(
      "docs/decisions/b.md",
      verifiedRecord({ by: "human:jjloneman", title: "B" })
    );

    // When - touching both
    const code = touch({
      recordPaths: ["docs/decisions/a.md", "docs/decisions/b.md"],
    });

    // Then - both re-stamped, the signed-off one still stable
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      `Re-stamped docs/decisions/a.md at ${STAMP_AT}.`,
      `Re-stamped docs/decisions/b.md at ${STAMP_AT}.`,
    ]);

    expect(repo.read("docs/decisions/a.md")).toBe(
      record([
        "type: Decision",
        "status: draft",
        `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
      ])
    );

    expect(repo.read("docs/decisions/b.md")).toContain("status: stable");

    expect(repo.read("docs/decisions/b.md")).toContain(
      `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`
    );
  });

  test("re-stamps past a sign-off made in the same second, which a later one covers", () => {
    // Given - a record signed off in the second it's touched in, and one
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

    // When - touching both
    const code = touch({
      recordPaths: ["docs/decisions/a.md", "docs/decisions/b.md"],
    });

    // Then - only the first takes milliseconds, so its sign-off is history
    expect(code).toBe(EXIT_CODES.ok);

    const text = repo.read("docs/decisions/a.md");
    const summary = readRecordSummary({ text, verifiedBy: "human:jjloneman" });

    expect(summary).toMatchObject({
      generatedAt: "2026-11-25T10:00:00.001Z",
      status: "stable",
      verifiedAt: STAMP_AT,
    });

    expect(readTier(text)).toBe("unverified");

    expect(repo.read("docs/decisions/b.md")).toContain(
      `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`
    );

    expect(infos).toStrictEqual([
      "Re-stamped docs/decisions/a.md at 2026-11-25T10:00:00.001Z.",
      `Re-stamped docs/decisions/b.md at ${STAMP_AT}.`,
    ]);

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

  test("takes out a reason an earlier re-stamp wrote", () => {
    // Given - a draft the merge driver re-stamped with its reason
    repo.write(
      "docs/decisions/a.md",
      record([
        "type: Decision",
        "status: draft",
        "generated: { by: merge-driver/1, at: 2026-10-01T15:00:00Z }",
        'x-okf-restamp-reason: "a merge combined two versions"',
      ])
    );

    // When - touching it
    const code = touch();

    // Then - re-stamped, with the old reason taken out
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("docs/decisions/a.md")).toBe(
      record([
        "type: Decision",
        "status: draft",
        `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
      ])
    );
  });

  test("sets a stable record back to draft with --draft, keeping verified", () => {
    // Given - a signed-off record
    repo.write(
      "docs/decisions/a.md",
      verifiedRecord({ by: "human:jjloneman", title: "A" })
    );

    // When - touching it with --draft
    const code = touch({ shouldDraft: true });

    // Then - a draft, re-stamped, its sign-off kept
    expect(code).toBe(EXIT_CODES.ok);

    expect(repo.read("docs/decisions/a.md")).toBe(
      record([
        "type: Decision",
        'title: "A"',
        "status: draft",
        `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
        "verified: { by: human:jjloneman, at: 2026-10-02T13:30:00Z }",
      ])
    );
  });

  test("writes nothing when any record refuses", () => {
    // Given - a draft, and a record touch refuses
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    repo.write("docs/decisions/b.md", REFUSED);

    // When - touching both
    const code = touch({
      recordPaths: ["docs/decisions/a.md", "docs/decisions/b.md"],
    });

    // Then - the refusal, and neither written
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "docs/decisions/b.md: `generated` isn't a mapping; edit the record by hand",
      "Nothing was written.",
    ]);

    expect(infos).toStrictEqual([]);
    expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);
    expect(repo.read("docs/decisions/b.md")).toBe(REFUSED);
  });

  test("prints a refusal's control characters as spaces", () => {
    // Given - a record whose refusal quotes an escape character
    repo.write(
      "docs/decisions/a.md",
      "---\ngenerated: x\u001b[31m\n---\n# Title\n"
    );

    // When - touching it
    const code = touch();

    // Then - refused, with no escape character
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toHaveLength(2);
    expect(errors[0]).not.toContain("\u001b");
  });

  test.each([
    {
      description: "a path that isn't a record",
      reason: "docs/decisions/index.md isn't a record in docs/decisions.",
      recordPath: "docs/decisions/index.md",
    },
    {
      description: "a record that doesn't exist",
      reason: "No record at docs/decisions/missing.md.",
      recordPath: "docs/decisions/missing.md",
    },
  ])("refuses $description", ({ reason, recordPath }) => {
    // Given - a bundle with a record
    repo.write("docs/decisions/a.md", DRAFT_RECORD);

    // When - touching the path
    const code = touch({ recordPaths: [recordPath] });

    // Then - refused
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([reason]);
  });

  test("refuses a file without frontmatter", () => {
    // Given - a Markdown file with no frontmatter block
    repo.write("docs/decisions/a.md", "# Notes\n");

    // When - touching it
    const code = touch();

    // Then - refused, the file as it was
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      "docs/decisions/a.md has no frontmatter block, so it isn't a record (§3.2).",
      "Nothing was written.",
    ]);

    expect(repo.read("docs/decisions/a.md")).toBe("# Notes\n");
  });

  test("refuses a record that's a symlink", () => {
    // Given - a record linked to a file outside the bundle
    repo.write("elsewhere.md", DRAFT_RECORD);
    repo.write("docs/decisions/a.md", DRAFT_RECORD);
    rmSync(path.join(repo.root, "docs/decisions/a.md"));

    symlinkSync(
      "../../elsewhere.md",
      path.join(repo.root, "docs/decisions/a.md")
    );

    // When - touching it
    const code = touch();

    // Then - refused, the file it points to as it was
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors[0]).toMatch(
      /^docs\/decisions\/a\.md is a symlink, or inside one, to /u
    );

    expect(repo.read("elsewhere.md")).toBe(DRAFT_RECORD);
  });

  test("refuses a --by that isn't an actor", () => {
    // Given - a draft
    repo.write("docs/decisions/a.md", DRAFT_RECORD);

    // When - touching it by a name with a space
    const code = touch({ by: "claude code" });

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
      // When - touching it
      const code = touch();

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

      expect(infos).toStrictEqual([]);
      expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);
    } finally {
      chmodSync(filePath, 0o644);
    }
  });

  test("--dry-run prints the edit a real run makes, and writes nothing", () => {
    // Given - a draft
    repo.write("docs/decisions/a.md", DRAFT_RECORD);

    // When - touching it as a dry run
    const code = touch({ isDryRun: true });

    // Then - the diff of the re-stamp, and the record as it was
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      [
        "--- a/docs/decisions/a.md",
        "+++ b/docs/decisions/a.md",
        "@@ -4 +4 @@",
        "-generated: { by: claude-code/2.1.316, at: 2026-10-01T15:00:00Z }",
        `+generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
      ].join("\n"),
      `Would re-stamp docs/decisions/a.md at ${STAMP_AT}.`,
      "Dry run: nothing was written.",
    ]);

    expect(repo.read("docs/decisions/a.md")).toBe(DRAFT_RECORD);

    // When - touching it for real
    touch();

    // Then - the edit the dry run printed
    expect(repo.read("docs/decisions/a.md")).toBe(
      record([
        "type: Decision",
        "status: draft",
        `generated: { by: "${STAMP_BY}", at: "${STAMP_AT}" }`,
      ])
    );
  });

  test("--dry-run still fails on a record that refuses", () => {
    // Given - a record touch refuses
    repo.write("docs/decisions/a.md", REFUSED);

    // When - touching it as a dry run
    const code = touch({ isDryRun: true });

    // Then - the refusal a real run gives
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.at(-1)).toBe("Nothing was written.");
    expect(infos).toStrictEqual([]);
  });
});
