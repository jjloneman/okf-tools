import { describe, expect, test } from "vitest";

import {
  citing,
  COMMIT,
  fakeObjects,
  file,
  HEAD,
  sameAtBoth,
} from "#test/cited";
import { BLOB, changed, DRAFT, sourceChanged } from "#test/review";

import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { DraftLine } from "./sign-off-lines.ts";

import { readHeadFacts } from "./sign-off-head-facts.ts";

/** The paths the fake head doesn't hold unless a test gives them. */
const ABSENT_UNLESS_GIVEN: ReadonlySet<string> = new Set([
  "kb/a.md",
  "okf.config.json",
]);

/** The head's package.json, naming the `kb` bundle. */
const PACKAGE_JSON = JSON.stringify({ okf: { bundles: ["kb"] } });

/** kb/a.md as the head holds it, citing src/a.ts. */
const RECORD = file(citing("../src/a.ts"));

/**
 * A fake client: files at the head by path, and object IDs as `fakeObjects`
 * answers them, recording each read.
 */
function fakeClient(params: {
  /** The files at the head, or `false` to fail every read. @example `{}` */
  files?: false | Readonly<Record<string, string>>;

  /** The object IDs, or a failure. @example `{ isOk: true, value: … }` */
  ids?: Outcome<Map<string, string | undefined>>;
}): {
  /** Each call made, in order. @example ["file package.json"] */
  calls: string[];

  /** The client. @example `fakeClient({}).client` */
  client: Pick<GitHubClient, "readFile" | "readObjectIds">;
} {
  const { files = {} } = params;
  const calls: string[] = [];
  const objects = fakeObjects(
    params.ids ?? { isOk: false, reason: "no objects" }
  );

  return {
    calls,
    client: {
      readFile: ({ path }) => {
        calls.push(`file ${path}`);

        if (files === false) {
          return Promise.resolve({
            isOk: false,
            reason: "GitHub answered 502",
          });
        }

        const text = files[path];

        return Promise.resolve({
          isOk: true,
          value:
            ABSENT_UNLESS_GIVEN.has(path) && text === undefined
              ? undefined
              : file(text ?? ""),
        });
      },
      readObjectIds: (expressions) => {
        calls.push(`objects ${String(expressions.length)}`);

        return objects.client.readObjectIds(expressions);
      },
    },
  };
}

/** The earlier comment's line for kb/a.md, at a blob, for `COMMIT`. */
function lineFor(blob: string): ReadonlyMap<string, DraftLine> {
  return new Map([["kb/a.md", { blob, commit: COMMIT, path: "kb/a.md" }]]);
}

describe("readHeadFacts", () => {
  test("reads nothing with no renewal and no earlier line", async () => {
    // Given - one draft, and no comment yet
    const { calls, client } = fakeClient({});

    // When - reading the facts
    const facts = await readHeadFacts({
      client,
      commitId: HEAD,
      drafts: [DRAFT],
      earlier: new Map(),
      files: changed([["kb/a.md", BLOB]]),
    });

    // Then - empty facts, and no call
    expect(facts).toStrictEqual({
      isOk: true,
      value: { headBlobs: new Map(), movedPaths: new Set() },
    });

    expect(calls).toStrictEqual([]);
  });

  test("reads a renewal's blob outside the diff once", async () => {
    // Given - a signed-off record outside the diff, two of its files changed
    const { calls, client } = fakeClient({ files: { "kb/a.md": "# A\n" } });

    // When - reading the facts
    const facts = await readHeadFacts({
      client,
      commitId: HEAD,
      drafts: [
        sourceChanged({ cited: "src/a.ts", isSignedOff: true }),
        sourceChanged({ cited: "src/b.ts", isSignedOff: true }),
      ],
      earlier: new Map(),
      files: changed([]),
    });

    // Then - its blob at the head, from one read
    expect(facts).toStrictEqual({
      isOk: true,
      value: {
        headBlobs: new Map([["kb/a.md", file("# A\n").sha]]),
        movedPaths: new Set(),
      },
    });

    expect(calls).toStrictEqual(["file kb/a.md"]);
  });

  test("reads no blob for a renewal outside the diff the head lacks", async () => {
    // Given - a signed-off record the head no longer holds
    const { client } = fakeClient({});

    // When - reading the facts
    const facts = await readHeadFacts({
      client,
      commitId: HEAD,
      drafts: [sourceChanged({ cited: "src/a.ts", isSignedOff: true })],
      earlier: new Map(),
      files: changed([]),
    });

    // Then - no blob
    expect(facts.isOk && facts.value.headBlobs).toStrictEqual(new Map());
  });

  test.each([
    {
      description: "the commit is gone",
      expected: new Set(["kb/a.md"]),
      ids: new Map([
        [`${COMMIT}:src/a.ts`, undefined],
        [`${HEAD}:src/a.ts`, undefined],
        [COMMIT, undefined],
      ]),
    },
    {
      description: "a cited file changed",
      expected: new Set(["kb/a.md"]),
      ids: new Map([...sameAtBoth(["src/a.ts"]), [`${HEAD}:src/a.ts`, "new"]]),
    },
    {
      description: "nothing changed",
      expected: new Set<string>(),
      ids: sameAtBoth(["src/a.ts"]),
    },
  ])(
    "moves a draft's line at its blob when $description",
    async ({ expected, ids }) => {
      // Given - the draft's earlier line at its blob at the head
      const { client } = fakeClient({
        files: {
          "kb/a.md": citing("../src/a.ts"),
          "package.json": PACKAGE_JSON,
        },
        ids: { isOk: true, value: ids },
      });

      // When - reading the facts
      const facts = await readHeadFacts({
        client,
        commitId: HEAD,
        drafts: [DRAFT],
        earlier: lineFor(RECORD.sha),
        files: changed([["kb/a.md", RECORD.sha]]),
      });

      // Then - moved, or not
      expect(facts.isOk && facts.value.movedPaths).toStrictEqual(expected);
    }
  );

  test("compares no line at another blob, which moves anyway", async () => {
    // Given - the draft's earlier line at an older blob
    const { calls, client } = fakeClient({
      files: { "kb/a.md": citing("../src/a.ts") },
    });

    // When - reading the facts
    const facts = await readHeadFacts({
      client,
      commitId: HEAD,
      drafts: [DRAFT],
      earlier: lineFor("0ld"),
      files: changed([["kb/a.md", RECORD.sha]]),
    });

    // Then - nothing moved here, and no config or object read
    expect(facts.isOk && facts.value.movedPaths).toStrictEqual(new Set());

    expect(calls).toStrictEqual(["file kb/a.md"]);
  });

  test("moves a renewal's line outside the diff by its head blob", async () => {
    // Given - a renewal outside the diff, its line at its head blob
    const { client } = fakeClient({
      files: { "kb/a.md": citing("../src/a.ts"), "package.json": PACKAGE_JSON },
      ids: {
        isOk: true,
        value: new Map([
          ...sameAtBoth(["src/a.ts"]),
          [`${HEAD}:src/a.ts`, "new"],
        ]),
      },
    });

    // When - reading the facts
    const facts = await readHeadFacts({
      client,
      commitId: HEAD,
      drafts: [sourceChanged({ cited: "src/a.ts", isSignedOff: true })],
      earlier: lineFor(RECORD.sha),
      files: changed([]),
    });

    // Then - moved
    expect(facts.isOk && facts.value.movedPaths).toStrictEqual(
      new Set(["kb/a.md"])
    );
  });

  test.each([
    {
      description: "no package.json",
      files: { "kb/a.md": citing("../src/a.ts") },
    },
    {
      description: "a package.json with no okf key",
      files: { "kb/a.md": citing("../src/a.ts"), "package.json": "{}" },
    },
  ])("moves no line when the head has $description", async ({ files }) => {
    /*
     * Given - a draft's line at its blob, in a repo naming its bundles
     * only through okf-check.yml's input
     */
    const { calls, client } = fakeClient({ files });

    // When - reading the facts
    const facts = await readHeadFacts({
      client,
      commitId: HEAD,
      drafts: [DRAFT],
      earlier: lineFor(RECORD.sha),
      files: changed([["kb/a.md", RECORD.sha]]),
    });

    // Then - nothing moved, and no object read
    expect(facts).toStrictEqual({
      isOk: true,
      value: { headBlobs: new Map(), movedPaths: new Set() },
    });

    expect(calls).toStrictEqual([
      "file kb/a.md",
      "file okf.config.json",
      "file package.json",
    ]);
  });

  test.each([
    {
      description: "a record's read",
      files: false as const,
      ids: undefined,
      reason: "kb/a.md couldn't be read at the head: `GitHub answered 502`",
    },
    {
      description: "the comparison",
      files: { "kb/a.md": citing("../src/a.ts"), "package.json": PACKAGE_JSON },
      ids: { isOk: false as const, reason: "rate limited" },
      reason: "kb/a.md's cited files couldn't be compared: rate limited",
    },
  ])(
    "fails when $description fails",
    async ({ description: _description, files, ids, reason }) => {
      // Given - a read GitHub fails
      const { client } = fakeClient({
        files,
        ...(ids === undefined ? {} : { ids }),
      });

      // When - reading the facts
      const facts = await readHeadFacts({
        client,
        commitId: HEAD,
        drafts: [DRAFT],
        earlier: lineFor(RECORD.sha),
        files: changed([["kb/a.md", RECORD.sha]]),
      });

      // Then - failed, saying why
      expect(facts).toStrictEqual(
        expect.objectContaining({
          isOk: false,
          reason: expect.stringContaining(reason) as unknown,
        })
      );
    }
  );
});
