import { describe, expect, test } from "vitest";

import {
  isInsideFolder,
  isNearestIndex,
  rememberProbes,
  resolveTarget,
} from "./index-links.ts";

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
});

describe("isInsideFolder", () => {
  test.each([
    { folder: "docs/d", isExpected: true, linkedPath: "docs/d/a.md" },
    { folder: "docs/d", isExpected: true, linkedPath: "docs/d/sub/a.md" },
    { folder: "docs/d", isExpected: false, linkedPath: "docs/dx/a.md" },
    { folder: "docs/d", isExpected: false, linkedPath: "other/a.md" },
    { folder: ".", isExpected: true, linkedPath: "docs/a.md" },
  ])(
    "says $isExpected for $linkedPath in $folder",
    ({ isExpected, ...params }) => {
      // Given/When/Then - in the folder or below it, by whole folder names
      expect(isInsideFolder(params)).toBe(isExpected);
    }
  );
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

describe("rememberProbes", () => {
  test("probes each path once, whatever it found", () => {
    // Given - a probe that counts its calls, finding only a.md
    const probed: string[] = [];
    const doesExist = rememberProbes((filePath) => {
      probed.push(filePath);

      return filePath === "a.md";
    });

    // When - asking about each path twice
    const answers = ["a.md", "b.md", "a.md", "b.md"].map(doesExist);

    // Then - the same answers, each path probed once
    expect({ answers, probed }).toStrictEqual({
      answers: [true, false, true, false],
      probed: ["a.md", "b.md"],
    });
  });
});
