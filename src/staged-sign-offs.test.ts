import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { HEAD_LINES } from "#test/records";
import { record, unwrap, useTestRepo, VERIFIED_BY } from "#test/repo";

import type { Candidate } from "./records.ts";

import {
  describeIndexPlan,
  listModeChanges,
  planIndexRevocations,
  stageRecords,
} from "./staged-sign-offs.ts";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

/** The record as `HEAD` holds it: a draft no one signed off. */
const DRAFT = record([...HEAD_LINES, "status: draft"]);

/** The record's path from the repo root. */
const FILE_PATH = "docs/decisions/b.md";

/** Name the record, with the text it holds on disk. */
function candidate(text: string): Pick<Candidate, "filePath" | "text"> {
  return { filePath: FILE_PATH, text };
}

describe("planIndexRevocations", () => {
  test("names a staged sign-off whose layout the edit refuses as stuck", () => {
    // Given - a committed draft, and a sign-off staged sharing its line with
    // another
    repo.write(FILE_PATH, DRAFT);
    repo.commitAll("add b");

    repo.write(
      FILE_PATH,
      record([
        ...HEAD_LINES,
        "status: stable",
        "verified: [ { by: human:someone, at: 2026-10-01T13:30:00Z },",
        "  { by: human:jjloneman, at: 2026-10-02T13:30:00Z } ]",
      ])
    );

    repo.git("add", FILE_PATH);

    // When - planning with the draft back on disk
    const plan = unwrap(
      planIndexRevocations({
        records: [candidate(DRAFT)],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - named, since staging the disk's copy can't be shown to take out
    // only the sign-off
    expect(plan).toStrictEqual({ stuckPaths: [FILE_PATH], toStagePaths: [] });
  });

  test("leaves a staged copy with only someone else's sign-off alone", () => {
    // Given - a committed draft, and someone else's sign-off staged
    repo.write(FILE_PATH, DRAFT);
    repo.commitAll("add b");

    repo.write(
      FILE_PATH,
      record([
        ...HEAD_LINES,
        "status: stable",
        "verified: { by: human:someone, at: 2026-10-02T13:30:00Z }",
      ])
    );

    repo.git("add", FILE_PATH);

    // When - planning
    const plan = unwrap(
      planIndexRevocations({
        records: [candidate(DRAFT)],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - nothing to stage or name
    expect(plan).toStrictEqual({ stuckPaths: [], toStagePaths: [] });
  });

  test("leaves a record whose name holds a line break alone", () => {
    // Given - a record whose name holds a line break, which git cat-file
    // can't name
    const record = { ...candidate(DRAFT), filePath: "docs/a\nb.md" };

    // When - planning
    const plan = unwrap(
      planIndexRevocations({
        records: [record],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    );

    // Then - nothing to stage or name
    expect(plan).toStrictEqual({ stuckPaths: [], toStagePaths: [] });
  });

  test("fails when git's copies can't be read", () => {
    // Given - an index git can't read
    repo.write(".git/index", "garbage\n");

    // When - planning
    const plan = planIndexRevocations({
      records: [candidate(DRAFT)],
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    // Then - the reason
    expect(plan.isOk).toBe(false);
  });
});

describe("listModeChanges", () => {
  test("lists a path whose file mode changed since it was staged", () => {
    // Given - two staged records, one made executable since
    repo.write(FILE_PATH, DRAFT);
    repo.write("docs/decisions/c.md", DRAFT);
    repo.git("add", FILE_PATH, "docs/decisions/c.md");
    chmodSync(path.join(repo.root, FILE_PATH), 0o755);

    // When - listing the mode changes
    const changed = listModeChanges({
      filePaths: [FILE_PATH, "docs/decisions/c.md"],
      repoRoot: repo.root,
    });

    // Then - only the executable one
    expect([...changed]).toStrictEqual([FILE_PATH]);
  });

  test("lists every path when git can't compare them", () => {
    // Given - an index git can't read
    repo.write(".git/index", "garbage\n");

    // When - listing the mode changes
    const changed = listModeChanges({
      filePaths: [FILE_PATH],
      repoRoot: repo.root,
    });

    // Then - the path, so it's named rather than staged
    expect([...changed]).toStrictEqual([FILE_PATH]);
  });
});

describe("stageRecords", () => {
  test("names each record git won't stage", () => {
    // Given - a record, and git's index locked by another process
    repo.write(FILE_PATH, DRAFT);
    writeFileSync(path.join(repo.root, ".git/index.lock"), "");

    // When - staging it
    const result = stageRecords({
      filePaths: [FILE_PATH],
      repoRoot: repo.root,
    });

    // Then - nothing staged, and the reason names the record
    expect(result.stagedPaths).toStrictEqual([]);
    expect(result.failures).toHaveLength(1);

    const refusal = String.raw`^git won't stage docs\/decisions\/b\.md,`;
    const cause = String.raw` so its index copy still holds the sign-off:`;
    const lock = String.raw` .*index\.lock`;

    expect(result.failures[0]).toMatch(
      new RegExp(String.raw`${refusal}${cause}${lock}`, "su")
    );
  });
});

describe("describeIndexPlan", () => {
  test("words what a run would stage, and what it can't", () => {
    // Given - one record to stage and one stuck

    // When - wording them for --dry-run
    const lines = describeIndexPlan({
      isDryRun: true,
      plan: { stuckPaths: ["kb/b.md"], toStagePaths: ["kb/a.md"] },
    });

    // Then - one line each
    expect(lines).toStrictEqual([
      "would stage kb/a.md, so git's index no longer holds the sign-off",
      "kb/b.md: git's index still holds the sign-off, which the next commit would take. Run `git add kb/b.md` to stage the revocation with the file's other changes, or `git restore --staged kb/b.md` to unstage it.",
    ]);
  });
});
