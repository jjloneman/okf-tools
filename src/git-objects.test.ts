import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import { readLocalObjectIds } from "./git-objects.ts";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

describe("readLocalObjectIds", () => {
  test("reads a commit's, a file's and a folder's ID, and none for what's missing", () => {
    // Given - a commit holding a file whose name has a space and an accent
    repo.write("kb/é a.md", "text\n");
    repo.commitAll("add a record");

    const head = repo.git("rev-parse", "HEAD").trim();
    const missing = "f".repeat(40);

    // When - reading each, with a path named like git's own answer
    const ids = readLocalObjectIds({
      expressions: [
        head,
        `${head}:kb/é a.md`,
        `${head}:kb`,
        `${head}:gone missing`,
        missing,
      ],
      repoRoot: repo.root,
    });

    // Then - git's own IDs, and nothing for what the clone lacks
    expect(ids).toStrictEqual(
      new Map([
        [`${head}:gone missing`, undefined],
        [`${head}:kb/é a.md`, repo.git("rev-parse", "HEAD:kb/é a.md").trim()],
        [`${head}:kb`, repo.git("rev-parse", "HEAD:kb").trim()],
        [head, head],
        [missing, undefined],
      ])
    );
  });

  test("reads a path with a line break without shifting the others", () => {
    // Given - a commit holding one, and another file
    repo.write("kb/a\nb.md", "text\n");
    repo.write("kb/c.md", "other text\n");
    repo.commitAll("add records");

    // When - reading both, and one that's missing
    const ids = readLocalObjectIds({
      expressions: ["HEAD:kb/a\nb.md", "HEAD:kb/c.md", "HEAD:kb/d\ne.md"],
      repoRoot: repo.root,
    });

    // Then - each its own ID
    expect(ids).toStrictEqual(
      new Map([
        ["HEAD:kb/a\nb.md", repo.git("rev-parse", "HEAD:kb/a\nb.md").trim()],
        ["HEAD:kb/c.md", repo.git("rev-parse", "HEAD:kb/c.md").trim()],
        ["HEAD:kb/d\ne.md", undefined],
      ])
    );
  });
});
