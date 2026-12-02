import { chmodSync, linkSync, renameSync, unlinkSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import {
  DISK_SPELLING,
  draftRecord,
  unwrap,
  useTestRepo,
  VERIFIED_BY,
} from "#test/repo";

import type { Outcome } from "./outcome.ts";

import {
  findOwningBundle,
  orderRecordPaths,
  resolveBundleDirs,
  resolveRecordPaths,
} from "./repo-paths.ts";
import { loadCandidates } from "./repo.ts";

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

describe("resolveRecordPaths, given names in another Unicode form", () => {
  test("keeps a record named in two Unicode forms once", () => {
    // Given - a record, named composed and decomposed
    repo.write("docs/decisions/caf\u00e9.md", draftRecord("Cafe"));

    // When - resolving both spellings
    const resolved = resolveRecordPaths({
      bundleDirs: ["docs/decisions"],
      cwd: repo.root,
      excludeGlobs: [],
      recordPaths: [
        "docs/decisions/caf\u00e9.md",
        "docs/decisions/cafe\u0301.md",
      ],
      repoRoot: repo.root,
    });

    // Then - one path, or the second refused as missing on a disk that
    // tells the forms apart
    expect(resolved).toMatchObject(
      DISK_SPELLING.isNormalizationInsensitive
        ? { isOk: true, value: ["docs/decisions/caf\u00e9.md"] }
        : { isOk: false }
    );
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
      reason: "docs/decisions/drafts/c.md is excluded by `okf.exclude`.",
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

describe("resolveRecordPaths, given a name git's index spells another way", () => {
  /** The records `resolveRecordPaths` resolves the names to. */
  function resolveNames(...recordPaths: string[]): Outcome<string[]> {
    return resolveRecordPaths({
      bundleDirs: ["docs/decisions"],
      cwd: repo.root,
      excludeGlobs: [],
      recordPaths,
      repoRoot: repo.root,
    });
  }

  /** The paths `loadCandidates` lists in the bundle. */
  function listCandidatePaths(): string[] {
    return unwrap(
      loadCandidates({
        bundleDirs: ["docs/decisions"],
        excludeGlobs: [],
        repoRoot: repo.root,
        verifiedBy: VERIFIED_BY,
      })
    ).candidates.map(({ filePath }) => filePath);
  }

  beforeEach(() => {
    repo.write("docs/decisions/a.md", draftRecord("A"));
    repo.write("docs/decisions/b.md", draftRecord("B"));
    repo.commitAll("add records");
  });

  test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
    "takes the index's spelling of a record renamed only in case on disk",
    () => {
      // Given - a committed record renamed only in case on disk
      renameSync(
        path.join(repo.root, "docs/decisions/a.md"),
        path.join(repo.root, "docs/decisions/A.md")
      );

      // When - naming it as the disk spells it, and listing the bundle
      const resolved = resolveNames("docs/decisions/A.md");
      const listed = listCandidatePaths();

      // Then - both spelled as git's index does
      expect({ listed, resolved }).toStrictEqual({
        listed: ["docs/decisions/a.md", "docs/decisions/b.md"],
        resolved: { isOk: true, value: ["docs/decisions/a.md"] },
      });
    }
  );

  test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
    "takes the index's folder for a new record in a folder renamed in case",
    () => {
      // Given - the bundle's folder renamed only in case on disk, and a new
      // record in it
      renameSync(
        path.join(repo.root, "docs/decisions"),
        path.join(repo.root, "docs/Decisions")
      );
      repo.write("docs/Decisions/c.md", draftRecord("C"));

      // When - resolving the bundle and the record as the disk spells them
      const bundles = resolveBundleDirs({
        bundleDirs: [path.join(repo.root, "docs/Decisions")],
        repoRoot: repo.root,
      });
      const resolved = resolveNames("docs/Decisions/c.md");

      // Then - both in the index's spelling of the folder
      expect({ bundles, resolved }).toStrictEqual({
        bundles: { isOk: true, value: ["docs/decisions"] },
        resolved: { isOk: true, value: ["docs/decisions/c.md"] },
      });
    }
  );

  test.skipIf(DISK_SPELLING.isCaseInsensitive)(
    "keeps the disk's spelling of a hard link differing only in case",
    () => {
      // Given - a hard link to a committed record, named in another case,
      // which git counts as a separate path
      linkSync(
        path.join(repo.root, "docs/decisions/a.md"),
        path.join(repo.root, "docs/decisions/A.md")
      );

      // When - naming the link, and listing the bundle
      const resolved = resolveNames("docs/decisions/A.md");
      const listed = listCandidatePaths();

      // Then - each kept as the disk spells it
      expect({ listed, resolved }).toStrictEqual({
        listed: [
          "docs/decisions/A.md",
          "docs/decisions/a.md",
          "docs/decisions/b.md",
        ],
        resolved: { isOk: true, value: ["docs/decisions/A.md"] },
      });
    }
  );

  test("lists a folder whose names can't be looked up, skipping them", () => {
    // Given - a committed record renamed only in case on disk, in a folder
    // that can be listed but not searched
    const folder = path.join(repo.root, "docs/decisions");

    renameSync(path.join(folder, "a.md"), path.join(folder, "A.md"));

    chmodSync(folder, 0o444);

    // When - listing the bundle
    const loaded = loadCandidates({
      bundleDirs: ["docs/decisions"],
      excludeGlobs: [],
      repoRoot: repo.root,
      verifiedBy: VERIFIED_BY,
    });

    chmodSync(folder, 0o755);

    // Then - listed without throwing, none of its records readable
    expect(loaded).toStrictEqual({
      isOk: true,
      value: { candidates: [], skipped: [] },
    });
  });

  test.skipIf(DISK_SPELLING.isCaseInsensitive)(
    "keeps the disk's spelling of another file differing only in case",
    () => {
      // Given - a new record whose name differs from a committed one's only
      // in case
      repo.write("docs/decisions/A.md", draftRecord("Other A"));

      // When - naming it
      const resolved = resolveNames("docs/decisions/A.md");

      // Then - kept, since it's another file
      expect(resolved).toStrictEqual({
        isOk: true,
        value: ["docs/decisions/A.md"],
      });
    }
  );

  test.skipIf(DISK_SPELLING.isCaseInsensitive)(
    "keeps the disk's spelling when the index's file is gone from disk",
    () => {
      // Given - a committed record deleted, and a new one differing from it
      // only in case
      unlinkSync(path.join(repo.root, "docs/decisions/a.md"));
      repo.write("docs/decisions/A.md", draftRecord("Other A"));

      // When - naming the new one
      const resolved = resolveNames("docs/decisions/A.md");

      // Then - kept as the disk spells it
      expect(resolved).toStrictEqual({
        isOk: true,
        value: ["docs/decisions/A.md"],
      });
    }
  );
});
