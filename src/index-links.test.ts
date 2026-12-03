import { describe, expect, test } from "vitest";

import { isNearestIndex, resolveTarget } from "./index-links.ts";

describe("isNearestIndex", () => {
  test.each([
    {
      description: "a path in the index's own folder",
      indexDir: "docs/d",
      isExpected: true,
      linkedPath: "docs/d/a.md",
    },
    {
      description: "a path below, with no index.md between",
      indexDir: "docs/d",
      isExpected: true,
      linkedPath: "docs/d/archive/2025/a.md",
    },
    {
      description: "a path below a folder with its own index.md",
      indexDir: "docs/d",
      isExpected: false,
      linkedPath: "docs/d/sub/2025/a.md",
    },
    {
      description: "a path in a sibling folder that shares a prefix",
      indexDir: "docs/d",
      isExpected: false,
      linkedPath: "docs/dx/a.md",
    },
    {
      description: "any path below a root index",
      indexDir: ".",
      isExpected: true,
      linkedPath: "docs/a.md",
    },
  ])("says $isExpected for $description", ({ isExpected, ...params }) => {
    // Given - only docs/d/sub has an index.md of its own
    const doesExist = (filePath: string): boolean =>
      filePath === "docs/d/sub/index.md";

    // When/Then - whether this index would list a record there
    expect(isNearestIndex({ doesExist, ...params })).toBe(isExpected);
  });

  test("probes no folder for a path outside the index's folder", () => {
    // Given - a probe that records each path it's asked about
    const probed: string[] = [];

    // When - asking about a path elsewhere in the repo
    const isNearest = isNearestIndex({
      doesExist: (filePath) => {
        probed.push(filePath);

        return false;
      },
      indexDir: "docs/d",
      linkedPath: "other/deep/a.md",
    });

    // Then - no, with nothing probed
    expect({ isNearest, probed }).toStrictEqual({
      isNearest: false,
      probed: [],
    });
  });
});

describe("resolveTarget", () => {
  test.each([
    { expected: "docs/d/a.md", target: "a.md" },
    { expected: "docs/d/my a.md", target: "<my%20a.md>" },
    { expected: "docs/x.md", target: "../x.md#part" },
    { expected: undefined, target: "https://x.test/a.md" },
    { expected: undefined, target: "../../../x.md" },
  ])("resolves $target to $expected", ({ expected, target }) => {
    // Given/When/Then - the path from the repo root, or none
    expect(resolveTarget({ indexDir: "docs/d", target })).toBe(expected);
  });
});
