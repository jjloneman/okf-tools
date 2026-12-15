import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";

import { unwrap, useTestRepo } from "#test/repo";

import type { Outcome } from "./outcome.ts";

import { listPathChanges } from "./git-history.ts";
import { type HeadChanges, readWorkingTree } from "./git-renames.ts";
import { readRecordLineages } from "./record-lineage.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/**
 * Read one record's lineage in the scratch repo, each commit as its subject
 * and the record's path there and in its parents.
 */
function readLineageOf(params: {
  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead?: boolean;

  /**
   * What reads the working tree, `readWorkingTree` by default.
   *
   * @example `() => ({ isOk: false, reason: "no" })`
   */
  readSinceHead?: () => Outcome<HeadChanges>;

  /** The record, from the repo root. @example "kb/a.md" */
  record: string;

  /** The repo's root folder, the scratch repo's by default. @example "/x" */
  repoRoot?: string;
}): {
  /** Why git couldn't say. @example `[]` */
  failures: string[];

  /**
   * Each commit as `subject: path < parent path`, newest first, or
   * `undefined` when the record has none.
   *
   * @example `["move a: kb/b.md < kb/a.md"]`
   */
  lineage: string[] | undefined;
} {
  const {
    hasHead = true,
    readSinceHead = () => readWorkingTree(repo.root),
    record,
    repoRoot = repo.root,
  } = params;
  const changes = unwrap(
    listPathChanges({ filePath: record, hasHead, repoRoot: repo.root })
  );
  const read = readRecordLineages({
    hasHead,
    readSinceHead,
    records: [{ changes, filePath: record }],
    repoRoot,
  });

  return {
    failures: read.failures,
    lineage: read.lineages
      .get(record)
      ?.map(
        ({ hash, parentPath, path: at }) =>
          `${repo.git("log", "-1", "--format=%s", hash).trim()}: ${at} < ${parentPath}`
      ),
  };
}

describe("readRecordLineages", () => {
  test("follows a record renamed with no change to its earlier history", () => {
    // Given - a record, edited, then moved whole with git mv
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.write("kb/a.md", "a2\n");
    repo.commitAll("edit a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move a");

    // When - reading its lineage
    const read = readLineageOf({ record: "kb/b.md" });

    // Then - the move, then its history at the old path
    expect(read).toStrictEqual({
      failures: [],
      lineage: [
        "move a: kb/b.md < kb/a.md",
        "edit a: kb/a.md < kb/a.md",
        "add a: kb/a.md < kb/a.md",
      ],
    });
  });

  test("follows a record renamed twice, into another folder", () => {
    // Given - a record moved, then moved again into a subfolder
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move a to b");
    mkdirSync(path.join(repo.root, "kb/sub"));
    repo.git("mv", "kb/b.md", "kb/sub/c.md");
    repo.commitAll("move b to c");

    // When - reading its lineage
    const read = readLineageOf({ record: "kb/sub/c.md" });

    // Then - both moves, back to where it was added
    expect(read.lineage).toStrictEqual([
      "move b to c: kb/sub/c.md < kb/b.md",
      "move a to b: kb/b.md < kb/a.md",
      "add a: kb/a.md < kb/a.md",
    ]);
  });

  test("follows a record moved back to its old path", () => {
    // Given - a record moved, edited there, then moved back
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move a to b");
    repo.write("kb/b.md", "b\n");
    repo.commitAll("edit b");
    repo.git("mv", "kb/b.md", "kb/a.md");
    repo.commitAll("move b back");

    // When - reading its lineage
    const read = readLineageOf({ record: "kb/a.md" });

    // Then - the edit at the other path, not the first add's history alone
    expect(read.lineage).toStrictEqual([
      "move b back: kb/a.md < kb/b.md",
      "edit b: kb/b.md < kb/b.md",
      "move a to b: kb/b.md < kb/a.md",
      "add a: kb/a.md < kb/a.md",
    ]);
  });

  test("doesn't follow a file with no sign-off moved and edited in one commit", () => {
    // Given - a file with no frontmatter moved and edited in one commit
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.write("kb/b.md", "b\n");
    repo.commitAll("move and edit a");

    // When - reading its lineage
    const read = readLineageOf({ record: "kb/b.md" });

    // Then - only the commit that added it at its new path
    expect(read.lineage).toStrictEqual(["move and edit a: kb/b.md < kb/b.md"]);
  });

  test("follows an uncommitted git mv to HEAD's history at the old path", () => {
    // Given - a record moved once in a commit, then again with git mv
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.commitAll("move a to b");
    repo.git("mv", "kb/b.md", "kb/c.md");

    // When - reading its lineage
    const read = readLineageOf({ record: "kb/c.md" });

    // Then - every commit, from the path it came from
    expect(read).toStrictEqual({
      failures: [],
      lineage: ["move a to b: kb/b.md < kb/a.md", "add a: kb/a.md < kb/a.md"],
    });
  });

  test("follows a move git was told of with git add -N", () => {
    // Given - a record moved with mv, its new path added with intent to add
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.git("reset", "--quiet");
    repo.git("add", "-N", "kb/b.md");

    // When - reading its lineage
    const read = readLineageOf({ record: "kb/b.md" });

    // Then - HEAD's history at the old path
    expect(read).toStrictEqual({
      failures: [],
      lineage: ["add a: kb/a.md < kb/a.md"],
    });
  });

  test("reads a record git's index added with no rename where it is", () => {
    // Given - a new record added with git add
    repo.write("kb/a.md", "a\n");
    repo.git("add", "kb/a.md");

    // When - reading its lineage
    const read = readLineageOf({ record: "kb/a.md" });

    // Then - nothing committed yet
    expect(read).toStrictEqual({ failures: [], lineage: [] });
  });

  test("reads no working tree for a record with no uncommitted changes", () => {
    // Given - a committed record
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    const readSinceHead = vi.fn(() => readWorkingTree(repo.root));

    // When - reading its lineage
    const { lineage } = readLineageOf({ readSinceHead, record: "kb/a.md" });

    // Then - no diff of the working tree
    expect(lineage).toStrictEqual(["add a: kb/a.md < kb/a.md"]);
    expect(readSinceHead).not.toHaveBeenCalled();
  });

  test("reads a record edited where it is, or not added, at its path", () => {
    // Given - a record committed and edited, and a new one not added
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.write("kb/a.md", "a2\n");
    repo.write("kb/b.md", "b\n");

    // When - reading both lineages
    const edited = readLineageOf({ record: "kb/a.md" });
    const untracked = readLineageOf({ record: "kb/b.md" });

    // Then - each one's own commits
    expect(edited.lineage).toStrictEqual(["add a: kb/a.md < kb/a.md"]);
    expect(untracked.lineage).toStrictEqual([]);
  });

  test("reads no working tree on a branch with no commits", () => {
    // Given - a record added to a branch with no commit yet
    repo.git("switch", "--quiet", "--orphan", "empty");
    repo.write("kb/a.md", "a\n");
    repo.git("add", "kb/a.md");
    const readSinceHead = vi.fn(() => readWorkingTree(repo.root));

    // When - reading its lineage
    const read = readLineageOf({
      hasHead: false,
      readSinceHead,
      record: "kb/a.md",
    });

    // Then - nothing, and no diff
    expect(read).toStrictEqual({ failures: [], lineage: [] });
    expect(readSinceHead).not.toHaveBeenCalled();
  });

  test("says why git couldn't read the working tree, with no lineage", () => {
    // Given - a record git's index added, and a working tree git can't read
    repo.write("kb/a.md", "a\n");
    repo.git("add", "kb/a.md");

    // When - reading its lineage
    const read = readLineageOf({
      readSinceHead: () => ({ isOk: false, reason: "no working tree" }),
      record: "kb/a.md",
    });

    // Then - the reason, and no lineage
    expect(read).toStrictEqual({
      failures: [
        "Couldn't tell which commits re-stamped or signed off kb/a.md: no working tree",
      ],
      lineage: undefined,
    });
  });

  test("says why git couldn't read the earlier path's history", () => {
    // Given - a record moved with git mv, and a HEAD git doesn't have
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    const working = unwrap(readWorkingTree(repo.root));

    // When - reading its lineage
    const read = readLineageOf({
      readSinceHead: () => ({
        isOk: true,
        value: { ...working, head: "0".repeat(40) },
      }),
      record: "kb/b.md",
    });

    // Then - git's reason, and no lineage
    expect(read.lineage).toBeUndefined();

    const question = String.raw`^Couldn't tell which commits`;
    const stamp = String.raw` re-stamped or signed off`;
    const record = String.raw` kb\/b\.md:`;
    const cause = String.raw` Couldn't read the history of kb\/a\.md: \S`;

    expect(read.failures).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${question}${stamp}${record}${cause}`, "u")
      ),
    ]);
  });

  test("skips a record whose earlier path has a line break", () => {
    // Given - a record the working tree says came from a path git can't name
    repo.write("kb/a.md", "a\n");
    repo.git("add", "kb/a.md");

    // When - reading its lineage
    const read = readLineageOf({
      readSinceHead: () => ({
        isOk: true,
        value: {
          changes: {
            renames: [{ from: "kb/x\ny.md", to: "kb/a.md" }],
            touched: new Set(["kb/a.md", "kb/x\ny.md"]),
          },
          head: repo.git("rev-parse", "HEAD").trim(),
        },
      }),
      record: "kb/a.md",
    });

    // Then - why, and no lineage
    expect(read).toStrictEqual({
      failures: [
        "Couldn't tell which commits re-stamped or signed off kb/a.md: git cat-file can't read its earlier path kb/x\ny.md",
      ],
      lineage: undefined,
    });
  });

  test("reads a commit that changed no file where the record is", () => {
    // Given - a record, then an empty commit given as one of its own
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("commit", "--quiet", "--allow-empty", "--message", "empty");
    const [hash = "", parent = ""] = repo
      .git("rev-parse", "HEAD", "HEAD^")
      .split("\n");
    const changes = unwrap(
      listPathChanges({
        filePath: "kb/a.md",
        hasHead: true,
        repoRoot: repo.root,
      })
    );
    const commits = changes.commits.map((commit) => ({
      ...commit,
      hash,
      parents: [parent],
    }));

    // When
    const { lineages } = readRecordLineages({
      hasHead: true,
      readSinceHead: () => readWorkingTree(repo.root),
      records: [{ changes: { ...changes, commits }, filePath: "kb/a.md" }],
      repoRoot: repo.root,
    });

    // Then - one commit, at the record's path on both sides
    expect(lineages.get("kb/a.md")).toMatchObject([
      { hash, isOriginUnclear: false, parentPath: "kb/a.md", path: "kb/a.md" },
    ]);
  });

  test("says why git couldn't read what the working tree moved", () => {
    // Given - a record moved and edited, not committed, and no repo to read
    repo.write("kb/a.md", "A.\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");
    repo.write("kb/b.md", "A, and more.\n");

    // When
    const { failures, lineage } = readLineageOf({
      record: "kb/b.md",
      repoRoot: path.join(repo.root, "missing"),
    });

    // Then - the reason, and no lineage
    expect(failures).toStrictEqual([
      expect.stringMatching(
        /^Couldn't tell which commits re-stamped or signed off kb\/b\.md: \S/u
      ),
    ]);

    expect(lineage).toBeUndefined();
  });

  test("says why git couldn't list a commit's changes", () => {
    // Given - a committed record, read from a folder git can't run in
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");

    // When - reading its lineage
    const read = readLineageOf({
      record: "kb/a.md",
      repoRoot: path.join(repo.root, "missing"),
    });

    // Then - git's reason, and no lineage
    expect(read.lineage).toBeUndefined();

    const question = String.raw`^Couldn't tell which commits`;
    const stamp = String.raw` re-stamped or signed off`;
    const record = String.raw` kb\/a\.md:`;
    const cause = String.raw` Couldn't list the files changed`;
    const history = String.raw` in a record's history: \S`;

    expect(read.failures).toStrictEqual([
      expect.stringMatching(
        new RegExp(
          String.raw`${question}${stamp}${record}${cause}${history}`,
          "u"
        )
      ),
    ]);
  });
});
