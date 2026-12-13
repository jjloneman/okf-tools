import { chmodSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { DISK_SPELLING, isRoot, useTestRepo } from "#test/repo";

import { makeExactProbe } from "./exact-paths.ts";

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
