import { describe, expect, test } from "vitest";

import {
  citing,
  COMMIT,
  fakeObjects,
  file,
  HEAD,
  sameAtBoth,
} from "#test/cited";

import { checkCitedSources } from "./sign-off-sources.ts";

/** How the fixtures ask again. */
const RETRY = "post the command again";

/** What a refusal adds for a record whose line the next OKF check moves. */
const AFTER_CHECK =
  "once the OKF check has run, which lists it again at the head, or verify it in a terminal: run `okf verify` and push";

describe("checkCitedSources", () => {
  test("lets a record through when every cited file is the same", async () => {
    // Given - a record citing a file that didn't change
    const { client, reads } = fakeObjects({
      isOk: true,
      value: sameAtBoth(["src/a.ts"]),
    });

    // When - checking it
    const checked = await checkCitedSources({
      bundleDirs: ["docs"],
      client,
      files: new Map([["docs/a.md", file(citing("../src/a.ts"))]]),
      head: HEAD,
      retry: RETRY,
      targets: [{ commit: COMMIT, path: "docs/a.md" }],
    });

    // Then - through, after one read of the commit and both sides
    expect(checked).toStrictEqual({ refused: [], unchanged: ["docs/a.md"] });

    expect(reads).toStrictEqual([
      [COMMIT, `${COMMIT}:src/a.ts`, `${HEAD}:src/a.ts`],
    ]);
  });

  test("reads nothing for a record that cites no file in the repo", async () => {
    // Given - a record citing only a URL
    const { client, reads } = fakeObjects({ isOk: false, reason: "unused" });

    // When - checking it
    const checked = await checkCitedSources({
      bundleDirs: ["docs"],
      client,
      files: new Map([["docs/a.md", file(citing("https://example.com"))]]),
      head: HEAD,
      retry: RETRY,
      targets: [{ commit: COMMIT, path: "docs/a.md" }],
    });

    // Then - through, with no read
    expect(checked).toStrictEqual({ refused: [], unchanged: ["docs/a.md"] });

    expect(reads).toStrictEqual([]);
  });

  test.each([
    {
      description: "changed",
      ids: new Map([
        [`${COMMIT}:src/a.ts`, "old"],
        [`${HEAD}:src/a.ts`, "new"],
        [COMMIT, COMMIT],
      ]),
    },
    {
      description: "added since",
      ids: new Map([
        [`${COMMIT}:src/a.ts`, undefined],
        [`${HEAD}:src/a.ts`, "new"],
        [COMMIT, COMMIT],
      ]),
    },
    {
      description: "removed since",
      ids: new Map([
        [`${COMMIT}:src/a.ts`, "old"],
        [`${HEAD}:src/a.ts`, undefined],
        [COMMIT, COMMIT],
      ]),
    },
  ])("refuses a record whose cited file was $description", async ({ ids }) => {
    // Given - a record citing that file, and one citing nothing
    const { client } = fakeObjects({ isOk: true, value: ids });

    // When - checking both
    const checked = await checkCitedSources({
      bundleDirs: ["docs"],
      client,
      files: new Map([
        ["docs/a.md", file(citing("../src/a.ts"))],
        ["docs/b.md", file(citing())],
      ]),
      head: HEAD,
      retry: RETRY,
      targets: [
        { commit: COMMIT, path: "docs/a.md" },
        { commit: COMMIT, path: "docs/b.md" },
      ],
    });

    // Then - the first refused, naming the file and the way out
    expect(checked).toStrictEqual({
      refused: [
        {
          path: "docs/a.md",
          reason: `cites \`src/a.ts\`, which changed after the sign-off comment listed it; check the record against it, then post the command again ${AFTER_CHECK}`,
        },
      ],
      unchanged: ["docs/b.md"],
    });
  });

  test("names at most three changed files, counting the rest", async () => {
    // Given - five cited files, four of them changed
    const paths = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"];
    const ids = sameAtBoth(paths);

    for (const path of paths.slice(0, 4)) {
      ids.set(`${HEAD}:${path}`, "new");
    }

    const { client } = fakeObjects({ isOk: true, value: ids });

    // When - checking the record
    const checked = await checkCitedSources({
      bundleDirs: ["docs"],
      client,
      files: new Map([
        ["docs/a.md", file(citing(...paths.map((path) => `../${path}`)))],
      ]),
      head: HEAD,
      retry: RETRY,
      targets: [{ commit: COMMIT, path: "docs/a.md" }],
    });

    // Then - three named, one counted, the files called "them"
    expect(checked.refused[0]?.reason).toBe(
      `cites \`src/a.ts\`, \`src/b.ts\`, \`src/c.ts\`, and 1 more file, which changed after the sign-off comment listed it; check the record against them, then post the command again ${AFTER_CHECK}`
    );
  });

  test("counts more than one file left unnamed as files", async () => {
    // Given - five cited files, all changed
    const paths = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"];
    const ids = new Map<string, string | undefined>([[COMMIT, COMMIT]]);

    for (const path of paths) {
      ids.set(`${COMMIT}:${path}`, "old");
      ids.set(`${HEAD}:${path}`, "new");
    }

    const { client } = fakeObjects({ isOk: true, value: ids });

    // When - checking the record
    const checked = await checkCitedSources({
      bundleDirs: ["docs"],
      client,
      files: new Map([
        ["docs/a.md", file(citing(...paths.map((path) => `../${path}`)))],
      ]),
      head: HEAD,
      retry: RETRY,
      targets: [{ commit: COMMIT, path: "docs/a.md" }],
    });

    // Then - "2 more files"
    expect(checked.refused[0]?.reason).toContain("and 2 more files, which");
  });

  test("refuses a record whose comment's commit GitHub no longer has", async () => {
    // Given - the commit gone, and the path missing on both sides
    const { client } = fakeObjects({
      isOk: true,
      value: new Map([
        [`${COMMIT}:src/a.ts`, undefined],
        [`${HEAD}:src/a.ts`, undefined],
        [COMMIT, undefined],
      ]),
    });

    // When - checking it
    const checked = await checkCitedSources({
      bundleDirs: ["docs"],
      client,
      files: new Map([["docs/a.md", file(citing("../src/a.ts"))]]),
      head: HEAD,
      retry: RETRY,
      targets: [{ commit: COMMIT, path: "docs/a.md" }],
    });

    // Then - refused, not read as unchanged
    expect(checked).toStrictEqual({
      refused: [
        {
          path: "docs/a.md",
          reason: `has a line in the sign-off comment written for commit ccccccc, which GitHub no longer has, as after a force-push, so the files it cites can't be checked against it; check the record against them, then post the command again ${AFTER_CHECK}`,
        },
      ],
      unchanged: [],
    });
  });

  test("refuses every record that cites a file when the read fails", async () => {
    // Given - a read GitHub refuses
    const { client } = fakeObjects({ isOk: false, reason: "rate limited" });

    // When - checking a record that cites a file
    const checked = await checkCitedSources({
      bundleDirs: ["docs"],
      client,
      files: new Map([["docs/a.md", file(citing("../src/a.ts"))]]),
      head: HEAD,
      retry: RETRY,
      targets: [{ commit: COMMIT, path: "docs/a.md" }],
    });

    // Then - refused, saying why
    expect(checked).toStrictEqual({
      failure: "rate limited",
      refused: [
        {
          path: "docs/a.md",
          reason:
            "couldn't have the files it cites checked against its line in the sign-off comment: `rate limited`; post the command again",
        },
      ],
      unchanged: [],
    });
  });
});
