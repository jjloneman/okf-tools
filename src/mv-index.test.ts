import { chmodSync, mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { MOVE_FROM } from "#test/records";
import { DISK_SPELLING, isRoot, record, unwrap, useTestRepo } from "#test/repo";

import type { IndexLister } from "./index-nearest.ts";
import type { IndexRecord } from "./index-sync.ts";
import type { BundleContext } from "./run-context.ts";

import { makeSameFileProbe } from "./exact-paths.ts";
import { readHeldIndexes } from "./index-command.ts";
import {
  findMoveIndexes,
  type MoveIndexes,
  planMoveIndexes,
} from "./mv-index.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The bundle's root index. */
const ROOT_INDEX = "docs/decisions/index.md";

/** The index of the subfolder some tests move the record into. */
const SUB_INDEX = "docs/decisions/sub/index.md";

/** Find the index that lists a path, from the indexes the bundle holds now. */
function findIndexHeld(): IndexLister {
  return unwrap(readHeldIndexes(makeContext())).findIndex;
}

/** The context each run reads: one bundle, nothing excluded. */
function makeContext(): BundleContext {
  return {
    bundleDirs: ["docs/decisions"],
    cwd: repo.root,
    excludeGlobs: [],
    output: {
      data: () => undefined,
      error: () => undefined,
      info: () => undefined,
    },
    repoRoot: repo.root,
  };
}

/**
 * Find the indexes for a move from `from` to `to`, then sync them over the
 * texts given, and each other index's text on disk.
 */
function planFor(params: {
  /** Where the record moves from, `MOVE_FROM` by default. @example "a.md" */
  from?: string;

  /** The stub the move leaves, none by default. @example `{ path: … }` */
  stub?: IndexRecord;

  /** The texts the move plans, by path. @example `new Map()` */
  texts?: ReadonlyMap<string, string>;

  /** Where the record moves. @example "docs/decisions/c.md" */
  to: string;
}): {
  /** The indexes found. @example `{ after: undefined, before: undefined }` */
  indexes: MoveIndexes;

  /** The sync's outcome. @example `{ isOk: true, value: new Map() }` */
  planned: ReturnType<typeof planMoveIndexes>;
} {
  const {
    from = MOVE_FROM,
    stub,
    texts = new Map<string, string>(),
    to,
  } = params;
  const context = makeContext();
  const findIndex = findIndexHeld();
  const indexes = findMoveIndexes({ findIndex, from, to });
  const allTexts = new Map(
    [indexes.before, indexes.after]
      .filter((indexPath) => indexPath !== undefined)
      .map((indexPath) => [indexPath, repo.read(indexPath)])
  );

  for (const [filePath, text] of texts) {
    allTexts.set(filePath, text);
  }

  return {
    indexes,
    planned: planMoveIndexes({
      context,
      findIndex,
      from,
      indexes,
      isRecordFile: makeSameFileProbe({ filePath: from, repoRoot: repo.root }),
      stub,
      texts: allTexts,
      to,
    }),
  };
}

/** A fabricated record with a title and a description. */
function titled(title: string): string {
  return record([
    "type: Decision",
    `title: "${title}"`,
    `description: "About ${title}."`,
  ]);
}

describe("findMoveIndexes", () => {
  test.each([
    {
      description: "the same index, for a rename in its folder",
      expected: { after: ROOT_INDEX, before: ROOT_INDEX },
      setUp: (): void => {
        repo.write(ROOT_INDEX, "# Decisions\n");
      },
      to: "docs/decisions/c.md",
    },
    {
      description: "the nearest index on each side",
      expected: { after: SUB_INDEX, before: ROOT_INDEX },
      setUp: (): void => {
        repo.write(ROOT_INDEX, "# Decisions\n");
        repo.write(SUB_INDEX, "# Sub\n");
      },
      to: "docs/decisions/sub/a.md",
    },
    {
      description: "none, in a bundle with no index",
      expected: { after: undefined, before: undefined },
      setUp: (): void => {
        mkdirSync(path.join(repo.root, "docs/decisions/sub"), {
          recursive: true,
        });
      },
      to: "docs/decisions/sub/a.md",
    },
  ])("finds $description", ({ expected, setUp, to }) => {
    // Given - the record, and the bundle's indexes
    repo.write(MOVE_FROM, titled("A"));
    setUp();

    // When/Then - the index on each side of the move
    expect(
      findMoveIndexes({ findIndex: findIndexHeld(), from: MOVE_FROM, to })
    ).toStrictEqual(expected);
  });
});

describe("planMoveIndexes", () => {
  test("keeps a renamed record listed where it was", () => {
    // Given - an index listing the record, its line already rewritten
    repo.write(MOVE_FROM, titled("A"));
    repo.write("docs/decisions/b.md", titled("B"));

    repo.write(
      ROOT_INDEX,
      "# Decisions\n\n- [A](a.md) - About A.\n- [B](b.md) - About B.\n"
    );

    const texts = new Map([
      [
        ROOT_INDEX,
        "# Decisions\n\n- [A](c.md) - About A.\n- [B](b.md) - About B.\n",
      ],
    ]);

    // When - planning a rename to c.md
    const { planned } = planFor({ texts, to: "docs/decisions/c.md" });

    // Then - the line synced in place
    expect(planned).toStrictEqual({
      isOk: true,
      value: new Map([
        [
          ROOT_INDEX,
          "# Decisions\n\n- [A](c.md) - About A.\n- [B](b.md) - About B.\n",
        ],
      ]),
    });
  });

  test("drops the line from the old index and adds it to the new one", () => {
    // Given - a root index listing the record, and a subfolder index
    repo.write(MOVE_FROM, titled("A"));
    repo.write("docs/decisions/b.md", titled("B"));

    repo.write(
      ROOT_INDEX,
      "# Decisions\n\n- [A](a.md) - About A.\n- [B](b.md) - About B.\n"
    );

    repo.write(SUB_INDEX, "# Sub\n");

    // When - planning a move into the subfolder
    const { indexes, planned } = planFor({ to: "docs/decisions/sub/a.md" });

    // Then - each index synced as okf index would after the move
    expect(indexes).toStrictEqual({ after: SUB_INDEX, before: ROOT_INDEX });

    expect(planned).toStrictEqual({
      isOk: true,
      value: new Map([
        [ROOT_INDEX, "# Decisions\n\n- [B](b.md) - About B.\n"],
        [SUB_INDEX, "# Sub\n\n- [A](a.md) - About A.\n"],
      ]),
    });
  });

  test.skipIf(!DISK_SPELLING.isNormalizationInsensitive)(
    "drops the old line when it names the record decomposed",
    () => {
      // Given - a record linked decomposed, which macOS finds, and a
      // subfolder index
      const from = "docs/decisions/café.md";

      repo.write(from, titled("Café"));
      repo.write(ROOT_INDEX, "# Decisions\n\n- [Café](café.md)\n");
      repo.write(SUB_INDEX, "# Sub\n");

      // When - planning a move into the subfolder
      const { planned } = planFor({
        from,
        to: "docs/decisions/sub/café.md",
      });

      // Then - the record leaves the old index in either form
      expect(planned).toStrictEqual({
        isOk: true,
        value: new Map([
          [ROOT_INDEX, "# Decisions\n\n"],
          [SUB_INDEX, "# Sub\n\n- [Café](café.md) - About Café.\n"],
        ]),
      });
    }
  );

  test("keeps a line in the old index that already names the new path", () => {
    // Given - a root index whose line was rewritten to the subfolder, which
    // has an index of its own
    repo.write(MOVE_FROM, titled("A"));
    repo.write(ROOT_INDEX, "# Decisions\n\n- [A](a.md) - About A.\n");
    repo.write(SUB_INDEX, "# Sub\n");
    const texts = new Map([
      [ROOT_INDEX, "# Decisions\n\n- [A](sub/a.md) - About A.\n"],
    ]);

    // When - planning the move into the subfolder
    const { planned } = planFor({ texts, to: "docs/decisions/sub/a.md" });

    // Then - the old index keeps the line, as a link to a file that will be
    // there, which is why okf mv leaves that line as it was
    expect(planned).toStrictEqual({
      isOk: true,
      value: new Map([
        [ROOT_INDEX, "# Decisions\n\n- [A](sub/a.md) - About A.\n"],
        [SUB_INDEX, "# Sub\n\n- [A](a.md) - About A.\n"],
      ]),
    });
  });

  test("drops a line naming a record gone from disk, as okf index does", () => {
    // Given - an index listing the record, and one that's gone
    repo.write(MOVE_FROM, titled("A"));

    repo.write(
      ROOT_INDEX,
      "# Decisions\n\n- [A](a.md) - About A.\n- [Gone](gone.md) - Gone.\n"
    );

    const texts = new Map([
      [
        ROOT_INDEX,
        "# Decisions\n\n- [A](c.md) - About A.\n- [Gone](gone.md) - Gone.\n",
      ],
    ]);

    // When - planning a rename to c.md
    const { planned } = planFor({ texts, to: "docs/decisions/c.md" });

    // Then - the renamed line kept, the gone one dropped
    expect(planned).toStrictEqual({
      isOk: true,
      value: new Map([[ROOT_INDEX, "# Decisions\n\n- [A](c.md) - About A.\n"]]),
    });
  });

  test("syncs nothing in a bundle with no index", () => {
    // Given - the record, and no index anywhere
    repo.write(MOVE_FROM, titled("A"));

    // When - planning a rename
    const { planned } = planFor({ to: "docs/decisions/c.md" });

    // Then - nothing to sync
    expect(planned).toStrictEqual({ isOk: true, value: new Map() });
  });

  test("syncs no index the plan has no text for", () => {
    // Given - an index listing the record
    repo.write(MOVE_FROM, titled("A"));
    repo.write(ROOT_INDEX, "# Decisions\n\n- [A](a.md) - About A.\n");
    const findIndex = findIndexHeld();
    const to = "docs/decisions/c.md";

    // When - planning a rename with no planned texts
    const planned = planMoveIndexes({
      context: makeContext(),
      findIndex,
      from: MOVE_FROM,
      indexes: findMoveIndexes({ findIndex, from: MOVE_FROM, to }),
      isRecordFile: () => false,
      stub: undefined,
      texts: new Map(),
      to,
    });

    // Then - nothing synced, since the plan gave no text to sync
    expect(planned).toStrictEqual({ isOk: true, value: new Map() });
  });

  test("refuses an index that's a symlink", () => {
    // Given - the bundle's index, a symlink to a file inside it
    repo.write(MOVE_FROM, titled("A"));
    repo.write("docs/decisions/elsewhere.md", "# Elsewhere\n");
    symlinkSync("elsewhere.md", path.join(repo.root, ROOT_INDEX));

    // When - planning a rename
    const { planned } = planFor({ to: "docs/decisions/c.md" });

    // Then - refused, saying why
    expect(planned).toStrictEqual({
      isOk: false,
      reason: `${ROOT_INDEX} can't be synced: it's a symlink; an index is synced only at its own path`,
    });
  });

  test("refuses an index listing a record that can't be read", () => {
    // Given - an index, and a record beside it with invalid YAML
    repo.write(MOVE_FROM, titled("A"));
    repo.write("docs/decisions/bad.md", "---\ntitle: [unclosed\n---\n");
    repo.write(ROOT_INDEX, "# Decisions\n\n- [A](a.md) - About A.\n");

    // When - planning a rename
    const { planned } = planFor({ to: "docs/decisions/c.md" });

    // Then - refused, naming the record that can't be read
    const index = String.raw`^docs\/decisions\/index\.md`;
    const syncFailure = String.raw` can't be synced:`;
    const cause = String.raw` a record it lists can't be read\.`;
    const record = String.raw` .*docs\/decisions\/bad\.md`;

    expect(planned).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        new RegExp(String.raw`${index}${syncFailure}${cause}${record}`, "u")
      ) as unknown,
    });
  });

  test.each([
    {
      description: "the index that lists the record too",
      expected: new Map([
        [
          ROOT_INDEX,
          "# Decisions\n\n- [A](c.md) - About A.\n- [A (moved)](a.md) - Moved.\n",
        ],
      ]),
      to: "docs/decisions/c.md",
    },
    {
      description: "the old index alone, when the record leaves it",
      expected: new Map([
        [ROOT_INDEX, "# Decisions\n\n- [A (moved)](a.md) - Moved.\n\n"],
        [SUB_INDEX, "# Sub\n\n- [A](a.md) - About A.\n"],
      ]),
      to: "docs/decisions/sub/a.md",
    },
  ])("lists a stub in $description", ({ expected, to }) => {
    // Given - an index listing the record, and one in a subfolder
    repo.write(MOVE_FROM, titled("A"));
    repo.write(ROOT_INDEX, "# Decisions\n\n- [A](a.md) - About A.\n");
    repo.write(SUB_INDEX, "# Sub\n");

    // When - planning a move that leaves a stub
    const { planned } = planFor({
      stub: {
        description: "Moved.",
        path: MOVE_FROM,
        tags: [],
        title: "A (moved)",
      },
      texts:
        to === "docs/decisions/c.md"
          ? new Map([[ROOT_INDEX, "# Decisions\n\n- [A](c.md) - About A.\n"]])
          : new Map(),
      to,
    });

    // Then - each index's line for the record, and the stub's at its old path
    expect(planned).toStrictEqual({ isOk: true, value: expected });
  });

  test("refuses an index whose tag index markers are malformed", () => {
    // Given - an index with two tag index start markers
    repo.write(MOVE_FROM, titled("A"));

    repo.write(
      ROOT_INDEX,
      "# Decisions\n\n<!-- tag-index:start -->\n<!-- tag-index:start -->\n<!-- tag-index:end -->\n"
    );

    // When - planning a rename
    const { planned } = planFor({ to: "docs/decisions/c.md" });

    // Then - refused with the sync's problem
    expect(planned).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^docs\/decisions\/index\.md can't be synced: it has 2 /u
      ) as unknown,
    });
  });

  test.skipIf(isRoot)("says why when the bundle can't be listed", () => {
    // Given - a folder in the bundle no one may read
    repo.write(MOVE_FROM, titled("A"));
    repo.write(ROOT_INDEX, "# Decisions\n");
    const locked = path.join(repo.root, "docs/decisions/locked");
    mkdirSync(locked);
    chmodSync(locked, 0o000);

    try {
      // When - planning a rename
      const { planned } = planFor({ to: "docs/decisions/c.md" });

      // Then - why the bundle couldn't be listed
      expect(planned).toStrictEqual({
        isOk: false,
        reason: expect.stringContaining(
          "docs/decisions can't be listed: EACCES"
        ) as unknown,
      });
    } finally {
      chmodSync(locked, 0o755);
    }
  });
});
