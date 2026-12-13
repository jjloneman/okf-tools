import { describe, expect, test } from "vitest";

import {
  citing,
  COMMIT,
  fakeObjects,
  file,
  HEAD,
  sameAtBoth,
} from "#test/cited";

import {
  compareCitedObjects,
  isTakenAsPresent,
  listCitedPaths,
} from "./cited-objects.ts";

describe("listCitedPaths", () => {
  test("resolves each source as okf check does, sorted and once each", () => {
    // Given - relative, bundle-rooted, repeated and URL sources
    const text = citing(
      "../../src/b.ts",
      "/notes/c.md",
      "../../src/b.ts#L3",
      "https://example.com/x",
      "../../src"
    );

    // When - listing them
    const paths = listCitedPaths({
      bundleDirs: ["docs", "docs/decisions"],
      filePath: "docs/decisions/a.md",
      text: { isOk: true, value: text },
    });

    // Then - paths from the repo root, the nested bundle as the root of `/`
    expect(paths).toStrictEqual([
      "docs/decisions/notes/c.md",
      "src",
      "src/b.ts",
    ]);
  });

  test.each([
    {
      description: "text that couldn't be read",
      filePath: "docs/a.md",
      text: { isOk: false as const, reason: "isn't UTF-8" },
    },
    {
      description: "a file in no bundle",
      filePath: "other/a.md",
      text: { isOk: true as const, value: citing("../src/a.ts") },
    },
    {
      description: "a file with no frontmatter",
      filePath: "docs/a.md",
      text: { isOk: true as const, value: "# A\n" },
    },
  ])("lists nothing for $description", ({ filePath, text }) => {
    // When - listing its sources
    const paths = listCitedPaths({ bundleDirs: ["docs"], filePath, text });

    // Then - nothing to compare
    expect(paths).toStrictEqual([]);
  });
});

describe("compareCitedObjects", () => {
  test("says how each record's cited files compare", async () => {
    // Given - one record citing a file that changed, one citing one that didn't
    const ids = sameAtBoth(["src/a.ts", "src/b.ts"]);

    ids.set(`${HEAD}:src/a.ts`, "new");

    const { client } = fakeObjects({ isOk: true, value: ids });

    // When - comparing them
    const compared = await compareCitedObjects({
      bundleDirs: ["docs"],
      client,
      files: new Map([
        ["docs/a.md", file(citing("../src/a.ts"))],
        ["docs/b.md", file(citing("../src/b.ts"))],
      ]),
      head: HEAD,
      targets: [
        { commit: COMMIT, path: "docs/a.md" },
        { commit: COMMIT, path: "docs/b.md" },
      ],
    });

    // Then - the first changed, naming the file, the second unchanged
    expect(compared).toStrictEqual(
      new Map([
        ["docs/a.md", { changed: ["src/a.ts"], kind: "changed" }],
        ["docs/b.md", { kind: "unchanged" }],
      ])
    );
  });
});

describe("isTakenAsPresent", () => {
  test("takes any path as present", () => {
    // When/Then - present, whatever the path
    expect(isTakenAsPresent("kb/missing.md")).toBe(true);
  });
});
