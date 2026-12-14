import { describe, expect, test } from "vitest";

import {
  isInsideFolder,
  rememberProbes,
  resolveTarget,
} from "./index-links.ts";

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
    { expected: "docs/x.md", target: "/x.md" },
    { expected: "docs/a b.md", target: "/a%20b.md#top" },
    { expected: undefined, target: "/../x.md" },
    { expected: undefined, target: "//example.com/x.md" },
  ])("resolves $target to $expected", ({ expected, target }) => {
    // Given/When/Then - the path from the repo root, or none
    expect(
      resolveTarget({ bundleDir: "docs", indexDir: "docs/d", target })
    ).toBe(expected);
  });

  test("resolves no leading / outside a bundle", () => {
    // Given/When/Then - no bundle root to read it from
    expect(
      resolveTarget({ bundleDir: undefined, indexDir: ".", target: "/x.md" })
    ).toBeUndefined();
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
