import { beforeEach, describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  findOwningBundle,
  isDotPath,
  isRecordName,
  isUnderDotName,
  orderRecordPaths,
  resolveBundleDirs,
  resolveRecordPaths,
} from "./repo-paths.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("findOwningBundle", () => {
  test.each([
    {
      bundleDirs: ["docs", "docs/decisions"],
      description: "the deepest bundle that holds the path",
      expected: "docs/decisions",
      filePath: "docs/decisions/a.md",
    },
    {
      bundleDirs: ["docs", "docs/decisions"],
      description: "the outer bundle for a path beside the inner one",
      expected: "docs",
      filePath: "docs/a.md",
    },
    {
      bundleDirs: [".", "docs"],
      description: "the bundle `.` for a path in no other",
      expected: ".",
      filePath: "notes/a.md",
    },
    {
      bundleDirs: [".", "x"],
      description: "a one-letter bundle over the bundle `.`",
      expected: "x",
      filePath: "x/a.md",
    },
    {
      bundleDirs: ["docs/decisions"],
      description: "no bundle for a sibling sharing its prefix",
      expected: undefined,
      filePath: "docs/decisions-old/a.md",
    },
  ])("finds $description", ({ bundleDirs, expected, filePath }) => {
    // When/Then - the owning bundle, if any
    expect(findOwningBundle({ bundleDirs, filePath })).toBe(expected);
  });
});

describe("isDotPath", () => {
  test.each([
    {
      bundleDir: "kb",
      description: "a dot-folder below the bundle",
      expected: true,
      filePath: "kb/.drafts/a.md",
    },
    {
      bundleDir: "kb",
      description: "a dot-file",
      expected: true,
      filePath: "kb/.a.md",
    },
    {
      bundleDir: ".kb",
      description: "a bundle whose own name starts with a dot",
      expected: false,
      filePath: ".kb/a.md",
    },
    {
      bundleDir: "kb/caf\u00E9",
      description: "a path in another Unicode form than its bundle",
      expected: false,
      filePath: "kb/cafe\u0301/a.md",
    },
  ])("judges $description", ({ bundleDir, expected, filePath }) => {
    // When/Then - whether it's under a dot-path
    expect(isDotPath({ bundleDir, filePath })).toBe(expected);
  });
});

describe("isRecordName and isUnderDotName", () => {
  test.each([
    {
      bundleDirs: ["kb"],
      description: "a record",
      expected: { isRecord: true, isUnderDot: false },
      filePath: "kb/sub/a.md",
    },
    {
      bundleDirs: ["kb"],
      description: "a path under a dot-folder",
      expected: { isRecord: false, isUnderDot: true },
      filePath: "kb/.drafts/a.md",
    },
    {
      bundleDirs: ["kb", "kb/.inner"],
      description: "a record of a bundle inside another's dot-folder",
      expected: { isRecord: true, isUnderDot: true },
      filePath: "kb/.inner/a.md",
    },
    {
      bundleDirs: ["kb", "kb/.inner"],
      description: "a reserved name in a bundle inside another's dot-folder",
      expected: { isRecord: false, isUnderDot: false },
      filePath: "kb/.inner/index.md",
    },
    {
      bundleDirs: ["kb"],
      description: "a path outside every bundle",
      expected: { isRecord: false, isUnderDot: false },
      filePath: ".other/a.md",
    },
  ])("judges $description", ({ bundleDirs, expected, filePath }) => {
    // When/Then - whether it's a record, and whether it's under a dot-name
    expect({
      isRecord: isRecordName({ bundleDirs, filePath }),
      isUnderDot: isUnderDotName({ bundleDirs, filePath }),
    }).toStrictEqual(expected);
  });
});

describe("orderRecordPaths", () => {
  test("orders by first holding bundle, then path, each once", () => {
    // When - ordering paths from two overlapping bundles and none
    const ordered = orderRecordPaths({
      bundleDirs: ["docs/decisions", "docs"],
      filePaths: [
        "docs/z.md",
        "docs/decisions/b.md",
        "other/c.md",
        "docs/decisions/a/x.md",
        "docs/decisions/b.md",
        "docs/a.md",
      ],
    });

    // Then - the inner bundle's paths, then the outer's, the stray left out
    expect(ordered).toStrictEqual([
      "docs/decisions/a/x.md",
      "docs/decisions/b.md",
      "docs/a.md",
      "docs/z.md",
    ]);
  });

  test("lets the repo root hold every path", () => {
    // When - ordering under the root
    const ordered = orderRecordPaths({
      bundleDirs: ["."],
      filePaths: ["b.md", "a/c.md"],
    });

    // Then - both, by path
    expect(ordered).toStrictEqual(["a/c.md", "b.md"]);
  });

  test("never takes a sibling folder that shares the bundle's prefix", () => {
    // When - ordering a path in docs/decisions-old under docs/decisions
    const ordered = orderRecordPaths({
      bundleDirs: ["docs/decisions"],
      filePaths: ["docs/decisions-old/a.md"],
    });

    // Then - nothing
    expect(ordered).toStrictEqual([]);
  });
});

describe("resolveBundleDirs", () => {
  test("accepts a folder whose name starts with two dots", () => {
    // Given - a folder named ..archive inside the repo
    repo.write("..archive/a.md", "a\n");

    // When/Then - it, not "outside the repo"
    expect(
      resolveBundleDirs({
        bundleDirs: [`${repo.root}/..archive`],
        repoRoot: repo.root,
      })
    ).toStrictEqual({ isOk: true, value: ["..archive"] });
  });

  test("returns paths from the root, each once, with the root as .", () => {
    // Given - one bundle, named twice, and the root itself
    repo.write("docs/decisions/a.md", "a\n");
    const bundleDir = `${repo.root}/docs/decisions`;

    // When - resolving them
    const result = resolveBundleDirs({
      bundleDirs: [bundleDir, bundleDir, repo.root],
      repoRoot: repo.root,
    });

    // Then - each once
    expect(result).toStrictEqual({
      isOk: true,
      value: ["docs/decisions", "."],
    });
  });

  test.each([
    {
      description: "a directory outside the repo",
      dir: "/",
      reason: "/ is outside the repo at ROOT.",
    },
    {
      description: "a missing directory",
      dir: "ROOT/missing",
      reason: "No bundle directory at ROOT/missing.",
    },
    {
      description: "a file",
      dir: "ROOT/package.json",
      reason: "No bundle directory at ROOT/package.json.",
    },
  ])("rejects $description", ({ dir, reason }) => {
    // When/Then - why
    expect(
      resolveBundleDirs({
        bundleDirs: [dir.replace("ROOT", repo.root)],
        repoRoot: repo.root,
      })
    ).toStrictEqual({
      isOk: false,
      reason: reason.replaceAll("ROOT", repo.root),
    });
  });
});

describe("resolveRecordPaths", () => {
  beforeEach(() => {
    repo.write("docs/decisions/a.md", "a\n");
    repo.write("docs/decisions/index.md", "i\n");
    repo.write("docs/decisions/log.md", "l\n");
    repo.write("docs/decisions/notes.txt", "n\n");
    repo.write("docs/decisions/folder.md/inner.txt", "x\n");
    repo.write("docs/decisions/api/b.md", "b\n");
    repo.write("docs/decisions/api/index.md", "i\n");
    repo.write("docs/decisions/drafts/c.md", "c\n");
  });

  test("accepts a record in a folder of the bundle", () => {
    // When - naming a nested record
    const result = resolveRecordPaths({
      bundleDirs: ["docs/decisions"],
      cwd: repo.root,
      excludeGlobs: [],
      recordPaths: ["docs/decisions/api/b.md"],
      repoRoot: repo.root,
    });

    // Then - it
    expect(result).toStrictEqual({
      isOk: true,
      value: ["docs/decisions/api/b.md"],
    });
  });

  test("refuses a record the globs exclude", () => {
    // When - naming a record in an excluded folder
    const result = resolveRecordPaths({
      bundleDirs: ["docs/decisions"],
      cwd: repo.root,
      excludeGlobs: ["docs/decisions/drafts"],
      recordPaths: ["docs/decisions/drafts/c.md"],
      repoRoot: repo.root,
    });

    // Then - why
    expect(result).toStrictEqual({
      isOk: false,
      reason:
        "docs/decisions/drafts/c.md is excluded by `exclude` in the okf config.",
    });
  });

  test("returns paths from the root, each once", () => {
    // When - naming one record twice, from a subdirectory
    const result = resolveRecordPaths({
      bundleDirs: ["docs/decisions"],
      cwd: `${repo.root}/docs`,
      excludeGlobs: [],
      recordPaths: ["decisions/a.md", `${repo.root}/docs/decisions/a.md`],
      repoRoot: repo.root,
    });

    // Then - it once
    expect(result).toStrictEqual({
      isOk: true,
      value: ["docs/decisions/a.md"],
    });
  });

  test.each([
    {
      description: "a file outside the repo",
      reason: "/etc/hosts isn't a record in docs/decisions.",
      recordPath: "/etc/hosts",
    },
    {
      description: "a file outside the bundles",
      reason: "package.json isn't a record in docs/decisions.",
      recordPath: "package.json",
    },
    {
      description: "a non-Markdown file",
      reason: "docs/decisions/notes.txt isn't a record in docs/decisions.",
      recordPath: "docs/decisions/notes.txt",
    },
    {
      description: "the bundle's index",
      reason: "docs/decisions/index.md isn't a record in docs/decisions.",
      recordPath: "docs/decisions/index.md",
    },
    {
      description: "a nested folder's index",
      reason: "docs/decisions/api/index.md isn't a record in docs/decisions.",
      recordPath: "docs/decisions/api/index.md",
    },
    {
      description: "the bundle's log",
      reason: "docs/decisions/log.md isn't a record in docs/decisions.",
      recordPath: "docs/decisions/log.md",
    },
    {
      description: "a missing record",
      reason: "No record at docs/decisions/missing.md.",
      recordPath: "docs/decisions/missing.md",
    },
  ])("rejects $description", ({ reason, recordPath }) => {
    // When/Then - why
    expect(
      resolveRecordPaths({
        bundleDirs: ["docs/decisions"],
        cwd: repo.root,
        excludeGlobs: [],
        recordPaths: [recordPath],
        repoRoot: repo.root,
      })
    ).toStrictEqual({ isOk: false, reason });
  });
});
