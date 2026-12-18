import { describe, expect, test } from "vitest";

import {
  citing,
  COMMIT,
  fakeObjects,
  file,
  HEAD,
  sameAtBoth,
} from "#test/cited";
import { changed, DRAFT } from "#test/review";

import type { Outcome } from "./outcome.ts";

import { readHeadFacts } from "./sign-off-head-facts.ts";
import { checkCitedSources } from "./sign-off-sources.ts";

/** kb/a.md as the head holds it, citing two files. */
const RECORD = file(citing("../src/a.ts", "../src/b.ts"));

/** The head's package.json, naming the `kb` bundle. */
const PACKAGE_JSON = file(JSON.stringify({ okf: { bundles: ["kb"] } }));

/*
 * The comment moves a line exactly when a sign-off of it would refuse the
 * record for its cited files, since both go through `compareCitedObjects`.
 *
 * - A move the sign-off wouldn't need asks the signer to wait for nothing.
 *
 * - A refusal with no move leaves the signer stuck: the same line, refused
 *   again, until a push.
 */
describe("the comment's move and the sign-off's refusal", () => {
  test.each([
    {
      description: "nothing changed",
      ids: sameAtBoth(["src/a.ts", "src/b.ts"]),
      isMoved: false,
    },
    {
      description: "one cited file changed",
      ids: new Map([
        ...sameAtBoth(["src/a.ts", "src/b.ts"]),
        [`${HEAD}:src/b.ts`, "new"],
      ]),
      isMoved: true,
    },
    {
      description: "a cited file added at the head",
      ids: new Map([
        ...sameAtBoth(["src/a.ts"]),
        [`${COMMIT}:src/b.ts`, undefined],
        [`${HEAD}:src/b.ts`, "new"],
      ]),
      isMoved: true,
    },
    {
      description: "a cited file gone at the head",
      ids: new Map([
        ...sameAtBoth(["src/a.ts"]),
        [`${COMMIT}:src/b.ts`, "old"],
        [`${HEAD}:src/b.ts`, undefined],
      ]),
      isMoved: true,
    },
    {
      description: "the line's commit gone",
      ids: new Map<string, string | undefined>([
        [`${COMMIT}:src/a.ts`, undefined],
        [`${COMMIT}:src/b.ts`, undefined],
        [`${HEAD}:src/a.ts`, "a"],
        [`${HEAD}:src/b.ts`, "b"],
        [COMMIT, undefined],
      ]),
      isMoved: true,
    },
  ])("agree when $description", async ({ ids, isMoved: isExpected }) => {
    // Given - the same objects for both
    const answer: Outcome<Map<string, string | undefined>> = {
      isOk: true,
      value: ids,
    };
    const { client } = fakeObjects(answer);

    // When - the comment reads the head, and a sign-off checks the record
    const facts = await readHeadFacts({
      client: {
        ...client,
        readFile: ({ path }) => {
          // The repo keeps its config in package.json, with no okf.config.json.
          if (path === "okf.config.json") {
            return Promise.resolve({ isOk: true, value: undefined });
          }

          return Promise.resolve({
            isOk: true,
            value: path === "package.json" ? PACKAGE_JSON : RECORD,
          });
        },
      },
      commitId: HEAD,
      drafts: [DRAFT],
      earlier: new Map([
        ["kb/a.md", { blob: RECORD.sha, commit: COMMIT, path: "kb/a.md" }],
      ]),
      files: changed([["kb/a.md", RECORD.sha]]),
    });
    const checked = await checkCitedSources({
      bundleDirs: ["kb"],
      client,
      files: new Map([["kb/a.md", RECORD]]),
      head: HEAD,
      retry: "post the command again",
      targets: [{ commit: COMMIT, path: "kb/a.md" }],
    });

    // Then - moved exactly when refused
    const isMoved = facts.isOk && facts.value.movedPaths.has("kb/a.md");
    const isRefused = checked.refused.some(({ path }) => path === "kb/a.md");

    expect(facts.isOk).toBe(true);
    expect(isMoved).toBe(isExpected);
    expect(isRefused).toBe(isExpected);
  });
});
