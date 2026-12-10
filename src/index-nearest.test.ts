import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import { buildIndexLister, listHeldIndexes } from "./index-nearest.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("buildIndexLister", () => {
  test.each([
    {
      description: "its own folder's index",
      expected: "kb/sub/index.md",
      filePath: "kb/sub/a.md",
    },
    {
      description: "the index above a folder with none",
      expected: "kb/index.md",
      filePath: "kb/other/2025/a.md",
    },
    {
      description: "the index above, for a gone path in a folder with none",
      expected: "kb/index.md",
      filePath: "kb/gone/a.md",
    },
    {
      description: "the nearest index, though one further up is held too",
      expected: "kb/sub/index.md",
      filePath: "kb/sub/deep/a.md",
    },
    {
      description: "no index for a path in a dot-folder",
      expected: undefined,
      filePath: "kb/.drafts/a.md",
    },
    {
      description: "no index for a path okf.exclude matches",
      expected: undefined,
      filePath: "kb/drafts/a.md",
    },
    {
      description: "the nested bundle's own index, never the outer one",
      expected: "kb/inner/index.md",
      filePath: "kb/inner/a.md",
    },
    {
      description: "no index in a nested bundle with no root index of its own",
      expected: undefined,
      filePath: "kb/bare/a.md",
    },
    {
      description: "no index for a path in no bundle",
      expected: undefined,
      filePath: "other/a.md",
    },
  ])("finds $description", ({ expected, filePath }) => {
    // Given - held indexes in kb and two bundles inside it, one with none
    const findIndex = buildIndexLister({
      bundleDirs: ["kb", "kb/inner", "kb/bare"],
      excludeGlobs: ["kb/drafts"],
      indexPaths: ["kb/index.md", "kb/sub/index.md", "kb/inner/index.md"],
    });

    // When/Then - the index that lists the path
    expect(findIndex(filePath)).toBe(expected);
  });

  test.each([
    {
      description: "the root index, from a bundle at the repo root",
      expected: "index.md",
      indexPaths: ["index.md"],
    },
    {
      description: "none, from a bundle at the repo root with no root index",
      expected: undefined,
      indexPaths: ["other/index.md"],
    },
  ])("finds $description", ({ expected, indexPaths }) => {
    // Given - a bundle at `.`
    const findIndex = buildIndexLister({
      bundleDirs: ["."],
      excludeGlobs: [],
      indexPaths,
    });

    // When/Then - the walk stops at the root
    expect(findIndex("sub/deep/a.md")).toBe(expected);
  });

  test("finds an index held in another Unicode form, spelled as held", () => {
    // Given - an index held with a decomposed é
    const held = "kb/café/index.md";
    const findIndex = buildIndexLister({
      bundleDirs: ["kb"],
      excludeGlobs: [],
      indexPaths: [held],
    });

    // When/Then - a path spelled composed finds it, as held
    expect(findIndex("kb/café/a.md")).toBe(held);
  });
});

describe("listHeldIndexes", () => {
  test("keeps only the indexes the bundles hold", () => {
    // Given - indexes git lists in the bundle, one at each kind of path
    repo.write("outside/index.md", "# Outside\n");
    mkdirSync(path.join(repo.root, "kb/linked"), { recursive: true });

    symlinkSync(
      "../../outside/index.md",
      path.join(repo.root, "kb/linked/index.md")
    );

    const listed = [
      "kb/index.md",
      "kb/sub/index.md",
      "kb/sub/a.md",
      "kb/.hidden/index.md",
      "kb/drafts/index.md",
      "kb/gone/index.md",
      "kb/linked/index.md",
      "kb/INDEX.md",
      "other/index.md",
    ];

    for (const filePath of listed.filter(
      (listedPath) =>
        listedPath !== "kb/gone/index.md" && listedPath !== "kb/linked/index.md"
    )) {
      repo.write(filePath, "# Index\n");
    }

    // When - listing the held ones
    const held = listHeldIndexes({
      bundleDirs: ["kb"],
      excludeGlobs: ["kb/drafts"],
      listed,
      repoRoot: repo.root,
    });

    // Then - not the dot-folder's, the excluded one, the gone one, the
    // symlink out of the bundle, another name, or one in no bundle
    expect(held).toStrictEqual(["kb/index.md", "kb/sub/index.md"]);
  });
});
