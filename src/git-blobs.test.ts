import path from "node:path";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  listFilesHolding,
  readCommittedText,
  readTextsAt,
} from "./git-blobs.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("readCommittedText", () => {
  test("reads a file as HEAD holds it, not as it is on disk", () => {
    // Given - a committed file, changed since
    repo.write("docs/a.md", "a\n");
    repo.commitAll("add a");
    repo.write("docs/a.md", "a2\n");

    // When - reading it at HEAD
    const result = readCommittedText({
      filePath: "docs/a.md",
      repoRoot: repo.root,
    });

    // Then - the committed text
    expect(result).toStrictEqual({ isOk: true, value: "a\n" });
  });

  test("reads a file HEAD doesn't have as undefined", () => {
    // Given - a file never committed
    repo.write("docs/a.md", "a\n");

    // When - reading it at HEAD
    const result = readCommittedText({
      filePath: "docs/a.md",
      repoRoot: repo.root,
    });

    // Then - nothing, and no failure
    expect(result).toStrictEqual({ isOk: true, value: undefined });
  });

  test("fails, naming the file, on a branch with no commits", () => {
    // Given - HEAD on a branch with no commits yet
    repo.git("checkout", "--quiet", "--orphan", "empty");

    // When - reading a file at HEAD
    const result = readCommittedText({
      filePath: "package.json",
      repoRoot: repo.root,
    });

    // Then - why
    expect(result).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^Couldn't read package\.json at HEAD: /u
      ) as unknown,
    });
  });
});

describe("readTextsAt", () => {
  test("reads each file as its commit holds it, in one call", () => {
    // Given - a file with a multi-byte character committed, then edited
    repo.write("kb/a.md", "é one\n");
    repo.commitAll("add a");
    const first = repo.git("rev-parse", "HEAD").trim();
    repo.write("kb/a.md", "é two\n");
    repo.commitAll("edit a");
    const second = repo.git("rev-parse", "HEAD").trim();

    // When - reading it at both commits, one missing file, and a missing
    // commit's
    const texts = readTextsAt({
      names: [
        `${first}:kb/a.md`,
        `${second}:kb/a.md`,
        `${second}:kb/b.md`,
        `${"0".repeat(40)}:kb/a.md`,
      ],
      repoRoot: repo.root,
    });

    // Then - each text, and nothing for the two missing
    expect(texts).toStrictEqual({
      isOk: true,
      value: new Map([
        [`${"0".repeat(40)}:kb/a.md`, undefined],
        [`${first}:kb/a.md`, "é one\n"],
        [`${second}:kb/a.md`, "é two\n"],
        [`${second}:kb/b.md`, undefined],
      ]),
    });
  });

  test("refuses a path with a line break", () => {
    // Given - a name whose path has a line break

    // When - reading it
    const texts = readTextsAt({
      names: ["HEAD:kb/a\nb.md"],
      repoRoot: repo.root,
    });

    // Then - why it can't
    expect(texts).toStrictEqual({
      isOk: false,
      reason: "git cat-file can't read a path with a line break",
    });
  });

  test("says why git couldn't read them", () => {
    // Given - a folder that isn't there
    const repoRoot = path.join(repo.root, "missing");

    // When - reading a file from it
    const texts = readTextsAt({ names: ["HEAD:kb/a.md"], repoRoot });

    // Then - the failure
    expect(texts).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("ENOENT") as unknown,
    });
  });
});

describe("listFilesHolding", () => {
  test("lists the Markdown files a commit holds with any of the strings", () => {
    // Given - files holding the strings on a commit, a text file and an
    // uncommitted record holding one too, and a record holding neither
    repo.write("kb/a.md", "at: 2026-10-02T13:30:00Z\n");
    repo.write("docs/b.md", "at: 2026-10-03T13:30:00Z\n");
    repo.write("kb/c.md", "at: 2026-10-04T13:30:00Z\n");
    repo.write("notes.txt", "at: 2026-10-02T13:30:00Z\n");
    repo.commitAll("add them");
    const commit = repo.git("rev-parse", "HEAD").trim();

    repo.write("kb/d.md", "at: 2026-10-02T13:30:00Z\n");

    // When - listing the files holding two of the times
    const listed = listFilesHolding({
      commit,
      repoRoot: repo.root,
      texts: ["2026-10-02T13:30:00Z", "2026-10-03T13:30:00Z"],
    });

    // Then - the committed Markdown files holding them, wherever they are
    expect(listed).toStrictEqual({
      isOk: true,
      value: ["docs/b.md", "kb/a.md"],
    });
  });

  test("lists a file .gitattributes marks -diff, as git reads a binary one", () => {
    // Given - a repo whose Markdown is kept out of diffs
    repo.write(".gitattributes", "*.md -diff\n");
    repo.write("kb/a.md", "at: 2026-10-02T13:30:00Z\n");
    repo.commitAll("add it");

    // When - listing the files holding its time
    const listed = listFilesHolding({
      commit: repo.git("rev-parse", "HEAD").trim(),
      repoRoot: repo.root,
      texts: ["2026-10-02T13:30:00Z"],
    });

    // Then - the record all the same
    expect(listed).toStrictEqual({ isOk: true, value: ["kb/a.md"] });
  });

  test("lists none when no file holds them", () => {
    // Given - a commit with one record
    repo.write("kb/a.md", "at: 2026-10-02T13:30:00Z\n");
    repo.commitAll("add it");

    // When - listing the files holding another time
    const listed = listFilesHolding({
      commit: repo.git("rev-parse", "HEAD").trim(),
      repoRoot: repo.root,
      texts: ["2026-10-09T13:30:00Z"],
    });

    // Then - none
    expect(listed).toStrictEqual({ isOk: true, value: [] });
  });

  test("says why git couldn't search", () => {
    // Given - a commit git doesn't have
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add it");

    // When - searching it
    const listed = listFilesHolding({
      commit: "0".repeat(40),
      repoRoot: repo.root,
      texts: ["a"],
    });

    // Then - why
    expect(listed).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^Couldn't search the files at 0{40}: /u
      ) as unknown,
    });
  });
});
