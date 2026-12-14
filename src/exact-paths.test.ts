import { chmodSync, linkSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { DISK_SPELLING, isRoot, useTestRepo } from "#test/repo";

import { makeExactProbe, makeSameFileProbe } from "./exact-paths.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** Search and write, but no listing: a folder `readdir` refuses. */
const SEARCH_ONLY_MODE = 0o311;

/** Read, search and write for the owner, as `mkdir` leaves a folder. */
const FOLDER_MODE = 0o755;

describe("makeExactProbe", () => {
  test.each([
    { description: "a file as spelled", filePath: "docs/a.md", isFound: true },
    { description: "a folder", filePath: "docs", isFound: true },
    { description: "a trailing slash", filePath: "docs/", isFound: true },
    { description: "a `./` segment", filePath: "./docs/a.md", isFound: true },
    { description: "the repo root", filePath: ".", isFound: true },
    { description: "a missing file", filePath: "docs/b.md", isFound: false },
    {
      description: "a file in another case",
      filePath: "docs/A.md",
      isFound: false,
    },
    {
      description: "a folder in another case",
      filePath: "Docs/a.md",
      isFound: false,
    },
  ])("finds $description: $isFound", ({ filePath, isFound }) => {
    // Given - one file, in lowercase
    repo.write("docs/a.md", "");

    // When - probing a spelling of it
    const doesExist = makeExactProbe(repo.root);

    // Then - only the disk's own spelling is found, on every OS
    expect(doesExist(filePath)).toBe(isFound);
  });

  test.skipIf(!DISK_SPELLING.isNormalizationInsensitive)(
    "finds a decomposed name on disk by its composed spelling",
    () => {
      // Given - a file whose name the disk keeps decomposed
      repo.write("docs/café.md", "");

      // When - probing the composed spelling git prints
      const doesExist = makeExactProbe(repo.root);

      // Then - it's the same name
      expect(doesExist("docs/café.md")).toBe(true);
    }
  );

  test.skipIf(isRoot)(
    "trusts the file system for a folder it can't list",
    () => {
      // Given - a file in a folder that can be searched but not listed
      repo.write("docs/locked/a.md", "");
      const locked = path.join(repo.root, "docs/locked");
      chmodSync(locked, SEARCH_ONLY_MODE);

      try {
        // When - probing a file in it
        const doesExist = makeExactProbe(repo.root);

        // Then - the file system's answer stands
        expect(doesExist("docs/locked/a.md")).toBe(true);
      } finally {
        chmodSync(locked, FOLDER_MODE);
      }
    }
  );

  test("lists each folder once", () => {
    // Given - a file, probed once
    repo.write("docs/a.md", "");
    const doesExist = makeExactProbe(repo.root);
    expect(doesExist("docs/a.md")).toBe(true);

    // When - a second file appears after the folder was listed
    repo.write("docs/b.md", "");

    // Then - the first listing stands, so the new name isn't in it
    expect(doesExist("docs/b.md")).toBe(false);
  });
});

describe("makeSameFileProbe", () => {
  test.each([
    { description: "the file itself", isSame: true, otherPath: "docs/a.md" },
    { description: "another file", isSame: false, otherPath: "docs/b.md" },
    { description: "a missing path", isSame: false, otherPath: "docs/c.md" },
    { description: "a symlink to it", isSame: false, otherPath: "docs/l.md" },
    { description: "a hard link to it", isSame: true, otherPath: "docs/h.md" },
  ])("finds $description: $isSame", ({ isSame, otherPath }) => {
    // Given - a file, another one, and a symlink and a hard link to the first
    repo.write("docs/a.md", "A\n");
    repo.write("docs/b.md", "B\n");
    symlinkSync("a.md", path.join(repo.root, "docs/l.md"));

    linkSync(
      path.join(repo.root, "docs/a.md"),
      path.join(repo.root, "docs/h.md")
    );

    // When - probing a path against the first
    const isSameFile = makeSameFileProbe({
      filePath: "docs/a.md",
      repoRoot: repo.root,
    });

    // Then - only the same file on disk, by lstat, is found
    expect(isSameFile(otherPath)).toBe(isSame);
  });

  test.skipIf(!DISK_SPELLING.isNormalizationInsensitive)(
    "finds the file by its name in another Unicode form",
    () => {
      // Given - a file with a composed name
      repo.write("docs/café.md", "");

      // When - probing its decomposed spelling
      const isSameFile = makeSameFileProbe({
        filePath: "docs/café.md",
        repoRoot: repo.root,
      });

      // Then - the disk finds it as the same file
      expect(isSameFile("docs/café.md")).toBe(true);
    }
  );

  test.skipIf(DISK_SPELLING.isNormalizationInsensitive)(
    "finds a name in another Unicode form as another file",
    () => {
      // Given - a composed name and its decomposed twin, which a disk that
      // keeps the forms apart holds as two files
      repo.write("docs/café.md", "");
      repo.write("docs/café.md", "");

      // When - probing the twin against the composed one
      const isSameFile = makeSameFileProbe({
        filePath: "docs/café.md",
        repoRoot: repo.root,
      });

      // Then - it's another file
      expect(isSameFile("docs/café.md")).toBe(false);
    }
  );
});
