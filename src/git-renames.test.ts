import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  chainRenames,
  type ExactChanges,
  listCommitChanges,
  listExactChanges,
  listSimilarRenames,
  readHeadAlone,
  readHeadCommit,
  readWorkingTree,
} from "./git-renames.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A diff that changed nothing. */
const UNCHANGED: ExactChanges = { renames: [], touched: new Set() };

/** Build a diff's changes from its renames and the other paths it names. */
function changes(params: {
  /** Other paths the diff names. @example `["src/b.ts"]` */
  others?: readonly string[];

  /** Each rename, as `[from, to]`. @example `[["src/a.ts", "src/b.ts"]]` */
  renames?: readonly (readonly [string, string])[];
}): ExactChanges {
  const { others = [], renames = [] } = params;

  return {
    renames: renames.map(([from, to]) => ({ from, to })),
    touched: new Set([...renames.flat(), ...others]),
  };
}

describe("chainRenames", () => {
  test.each([
    {
      description: "a rename to HEAD the working tree didn't touch",
      expected: [{ from: "a", to: "b" }],
      sinceHead: changes({ others: ["z"] }),
      toHead: changes({ renames: [["a", "b"]] }),
    },
    {
      description: "a rename to HEAD then renamed again whole, to the newest",
      expected: [{ from: "a", to: "c" }],
      sinceHead: changes({ renames: [["b", "c"]] }),
      toHead: changes({ renames: [["a", "b"]] }),
    },
    {
      description: "a rename in the working tree that HEAD's diff didn't touch",
      expected: [{ from: "x", to: "y" }],
      sinceHead: changes({ renames: [["x", "y"]] }),
      toHead: changes({ others: ["z"] }),
    },
    {
      description: "nothing for a rename undone in the working tree",
      expected: [],
      sinceHead: changes({ renames: [["b", "a"]] }),
      toHead: changes({ renames: [["a", "b"]] }),
    },
    {
      description: "nothing for a rename's old path added back",
      expected: [],
      sinceHead: changes({ others: ["a"] }),
      toHead: changes({ renames: [["a", "b"]] }),
    },
    {
      description: "nothing for a rename then changed in the working tree",
      expected: [],
      sinceHead: changes({ others: ["b"] }),
      toHead: changes({ renames: [["a", "b"]] }),
    },
    {
      description: "nothing for a rename on to a path the commit had",
      expected: [],
      sinceHead: changes({ renames: [["b", "c"]] }),
      toHead: changes({ others: ["c"], renames: [["a", "b"]] }),
    },
    {
      description: "nothing for a working-tree rename from a changed path",
      expected: [],
      sinceHead: changes({ renames: [["x", "y"]] }),
      toHead: changes({ others: ["x"] }),
    },
    {
      description: "nothing for a working-tree rename to a path the commit had",
      expected: [],
      sinceHead: changes({ renames: [["x", "y"]] }),
      toHead: changes({ others: ["y"] }),
    },
  ])("lists $description", ({ expected, sinceHead, toHead }) => {
    // Given/When - a diff to HEAD and one from HEAD to the working tree
    const renames = chainRenames({ sinceHead, toHead });

    // Then - only the renames with no change from the commit on
    expect(renames).toStrictEqual(expected);
  });

  test("joins paths as git prints them, not by their key", () => {
    // Given - a rename to a composed name, then a decomposed one renamed on
    const composed = "src/café.ts";
    const decomposed = "src/café.ts";

    // When - chaining them
    const renames = chainRenames({
      sinceHead: changes({ renames: [[decomposed, "src/c.ts"]] }),
      toHead: changes({ renames: [["src/a.ts", composed]] }),
    });

    // Then - two files, so each rename stands alone and none chains
    expect(renames).toStrictEqual([
      { from: "src/a.ts", to: composed },
      { from: decomposed, to: "src/c.ts" },
    ]);
  });

  test("lists nothing when nothing changed", () => {
    // Given/When - two empty diffs
    const renames = chainRenames({ sinceHead: UNCHANGED, toHead: UNCHANGED });

    // Then - no rename
    expect(renames).toStrictEqual([]);
  });
});

describe("listExactChanges", () => {
  test("lists what changed since a commit, with the renames with no change", () => {
    /*
     * Given - files committed, then one renamed whole and committed, one
     * renamed whole and staged, one renamed and changed, one renamed with no
     * git mv, and one copied, with diff.relative set
     */
    repo.write("src/a.ts", "export const a = 1;\n");
    repo.write("src/b.ts", "export const b = 2;\n");
    repo.write("src/c.ts", "export const c = 3;\n");
    repo.write("src/d.ts", "export const d = 4;\n");
    repo.write("src/e.ts", "export const e = 5;\n");
    repo.commitAll("add the files");
    const base = repo.git("rev-parse", "HEAD").trim();
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a b.ts");
    repo.commitAll("move a");
    repo.git("mv", "src/b.ts", "src/lib/b.ts");
    repo.git("mv", "src/c.ts", "src/lib/c.ts");
    repo.write("src/lib/c.ts", "export const c = 30;\n");
    rmSync(path.join(repo.root, "src/d.ts"));
    repo.write("src/lib/d.ts", "export const d = 4;\n");
    repo.write("src/lib/e.ts", "export const e = 5;\n");
    repo.git("add", "src/lib/e.ts");

    repo.git("config", "diff.relative", "true");

    // When - listing the changes since the first commit, under a config
    // that writes paths from the folder git runs in
    const listed = listExactChanges({ from: base, repoRoot: repo.root });

    // Then - the two whole renames git was told of, from the repo root, and
    // every path the diff names
    expect(listed).toStrictEqual({
      isOk: true,
      value: {
        renames: [
          { from: "src/a.ts", to: "src/lib/a b.ts" },
          { from: "src/b.ts", to: "src/lib/b.ts" },
        ],
        touched: new Set([
          "src/a.ts",
          "src/b.ts",
          "src/c.ts",
          "src/d.ts",
          "src/lib/a b.ts",
          "src/lib/b.ts",
          "src/lib/c.ts",
          "src/lib/e.ts",
        ]),
      },
    });
  });

  test("lists what changed between two commits, leaving the working tree", () => {
    // Given - a file renamed in a commit, then renamed again and another
    // changed, uncommitted, with copies asked for
    repo.write("src/a.ts", "export const a = 1;\n");
    repo.write("src/b.ts", "export const b = 2;\n");
    repo.commitAll("add the files");
    const base = repo.git("rev-parse", "HEAD").trim();
    repo.git("mv", "src/a.ts", "src/c.ts");
    repo.write("src/d.ts", "export const b = 2;\n");
    repo.commitAll("move a and copy b");
    const head = repo.git("rev-parse", "HEAD").trim();
    repo.git("mv", "src/c.ts", "src/e.ts");
    repo.write("src/b.ts", "export const b = 20;\n");
    repo.git("config", "diff.renames", "copies");

    // When - listing the changes from the first commit to the second
    const listed = listExactChanges({
      from: base,
      repoRoot: repo.root,
      to: head,
    });

    // Then - the committed rename, and the copy as an added file
    expect(listed).toStrictEqual({
      isOk: true,
      value: {
        renames: [{ from: "src/a.ts", to: "src/c.ts" }],
        touched: new Set(["src/a.ts", "src/c.ts", "src/d.ts"]),
      },
    });
  });

  test("names an unmerged path as changed", () => {
    // Given - a merge that stopped on a conflict
    repo.write("a.md", "a\n");
    repo.commitAll("add a");
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("a.md", "side\n");
    repo.commitAll("change a on the side");
    repo.git("switch", "--quiet", "main");
    repo.write("a.md", "main\n");
    repo.commitAll("change a on main");
    const head = repo.git("rev-parse", "HEAD").trim();

    try {
      repo.git("merge", "--quiet", "--no-edit", "side");
    } catch {
      // The conflict is the point.
    }

    // When - listing the changes since HEAD
    const listed = listExactChanges({ from: head, repoRoot: repo.root });

    // Then - the path, once, and no rename
    expect(listed).toStrictEqual({
      isOk: true,
      value: { renames: [], touched: new Set(["a.md"]) },
    });
  });

  test.each([
    {
      description: "to the working tree",
      pattern:
        /^Couldn't list the files renamed in the working tree since 0{40}: \S/u,
      target: {},
    },
    {
      description: "to a commit",
      pattern: /^Couldn't list the files renamed since 0{40}: \S/u,
      target: { to: "HEAD" },
    },
  ])(
    "says why when git can't read the commit, $description",
    ({ pattern, target }) => {
      // Given/When - a hash no commit has
      const listed = listExactChanges({
        from: "0".repeat(40),
        repoRoot: repo.root,
        ...target,
      });

      // Then - git's reason, naming the commit
      expect(listed.isOk ? undefined : listed.reason).toMatch(pattern);
    }
  );

  test("says why when git can't read the index", () => {
    // Given - an index that isn't one
    const head = repo.git("rev-parse", "HEAD").trim();
    writeFileSync(path.join(repo.root, ".git/index"), "not an index\n");

    // When - listing the changes in the working tree
    const listed = listExactChanges({ from: head, repoRoot: repo.root });

    // Then - git's reason
    const failure = String.raw`^Couldn't list the files renamed`;
    const scope = String.raw` in the working tree`;
    const since = String.raw` since [\da-f]{40}: \S`;

    expect(listed.isOk ? undefined : listed.reason).toMatch(
      new RegExp(String.raw`${failure}${scope}${since}`, "u")
    );
  });
});

describe("readHeadCommit", () => {
  test("reads HEAD's commit as a full hash", () => {
    // Given/When - a repo with a commit
    const head = readHeadCommit(repo.root);

    // Then - its hash
    expect(head).toStrictEqual({
      isOk: true,
      value: repo.git("rev-parse", "HEAD").trim(),
    });
  });

  test("says why when HEAD has no commit", () => {
    // Given - a branch with no commit yet
    repo.git("switch", "--quiet", "--orphan", "empty");

    // When - reading HEAD's commit
    const head = readHeadCommit(repo.root);

    // Then - git's reason
    expect(head.isOk ? undefined : head.reason).toMatch(
      /^Couldn't read HEAD's commit: \S/u
    );
  });
});

describe("listCommitChanges", () => {
  test("lists what each commit changed, pairing only a rename with no change", () => {
    // Given - a rename with no change, an edit, and a rename with a change
    repo.write("kb/a.md", "a\n");
    repo.write("kb/b.md", "b\n");
    repo.commitAll("add a and b");
    repo.git("mv", "kb/a.md", "kb/c.md");
    repo.write("kb/d.md", "d\n");
    repo.commitAll("move a, add d");
    const moved = repo.git("rev-parse", "HEAD").trim();
    repo.write("kb/b.md", "b2\n");
    repo.commitAll("edit b");
    const edited = repo.git("rev-parse", "HEAD").trim();
    repo.git("mv", "kb/b.md", "kb/e.md");
    repo.write("kb/e.md", "e\n");
    repo.commitAll("move and change b");
    const changed = repo.git("rev-parse", "HEAD").trim();

    // When - listing the changes of all three
    const listed = listCommitChanges({
      commits: [moved, edited, changed],
      repoRoot: repo.root,
    });

    // Then - each commit's paths, and only the rename with no change
    expect(listed).toStrictEqual({
      isOk: true,
      value: new Map([
        [changed, changes({ others: ["kb/b.md", "kb/e.md"] })],
        [edited, changes({ others: ["kb/b.md"] })],
        [
          moved,
          changes({ others: ["kb/d.md"], renames: [["kb/a.md", "kb/c.md"]] }),
        ],
      ]),
    });
  });

  test("says why when git can't read a commit", () => {
    // Given/When - a commit git doesn't have
    const listed = listCommitChanges({
      commits: ["0".repeat(40)],
      repoRoot: repo.root,
    });

    // Then - git's reason
    expect(listed.isOk ? undefined : listed.reason).toMatch(
      /^Couldn't list the files changed in a record's history: \S/u
    );
  });
});

describe("readHeadAlone", () => {
  test("reads HEAD's commit, and no change since it", () => {
    // Given - a file moved with git mv, uncommitted
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");

    // When - reading HEAD alone
    const read = readHeadAlone(repo.root);

    // Then - HEAD, and not the move
    expect(read).toStrictEqual({
      isOk: true,
      value: {
        changes: { renames: [], touched: new Set() },
        head: repo.git("rev-parse", "HEAD").trim(),
      },
    });
  });

  test("says why when HEAD has no commit", () => {
    // Given - a branch with no commit yet
    repo.git("switch", "--quiet", "--orphan", "empty");

    // When - reading HEAD alone
    const read = readHeadAlone(repo.root);

    // Then - git's reason
    expect(read.isOk ? undefined : read.reason).toMatch(
      /^Couldn't read HEAD's commit: \S/u
    );
  });
});

describe("readWorkingTree", () => {
  test("reads HEAD's commit and the renames since it", () => {
    // Given - a file moved with git mv, uncommitted
    repo.write("kb/a.md", "a\n");
    repo.commitAll("add a");
    repo.git("mv", "kb/a.md", "kb/b.md");

    // When - reading the working tree
    const read = readWorkingTree(repo.root);

    // Then - HEAD and the rename
    expect(read).toStrictEqual({
      isOk: true,
      value: {
        changes: {
          renames: [{ from: "kb/a.md", to: "kb/b.md" }],
          touched: new Set(["kb/a.md", "kb/b.md"]),
        },
        head: repo.git("rev-parse", "HEAD").trim(),
      },
    });
  });

  test("says why when HEAD has no commit", () => {
    // Given - a branch with no commit yet
    repo.git("switch", "--quiet", "--orphan", "empty");

    // When - reading the working tree
    const read = readWorkingTree(repo.root);

    // Then - git's reason
    expect(read.isOk ? undefined : read.reason).toMatch(
      /^Couldn't read HEAD's commit: \S/u
    );
  });

  test("says why when git can't diff the working tree", () => {
    // Given - an index that isn't one
    writeFileSync(path.join(repo.root, ".git/index"), "not an index\n");

    // When - reading the working tree
    const read = readWorkingTree(repo.root);

    // Then - git's reason
    expect(read.isOk ? undefined : read.reason).toMatch(
      /^Couldn't list the files renamed in the working tree since/u
    );
  });
});

/**
 * A path's length no OS runs a command with: past Linux's 128 KiB for one
 * argument and macOS's 1 MiB for them all.
 */
const TOO_LONG = 2 * 1024 * 1024;

describe("listSimilarRenames", () => {
  /**
   * Commit a module and a Markdown file, then move each a folder over with
   * one line changed, and commit that.
   *
   * @returns the two commits, as full hashes.
   */
  function commitMoves(): {
    /** The commit before the moves. @example "5e6f7a8b…" */
    from: string;

    /** The commit that moved them. @example "9a8b7c6d…" */
    to: string;
  } {
    repo.write(
      "src/a.ts",
      'import { x } from "./x.ts";\n\nexport const a = x;\n'
    );

    repo.write("docs/x.md", "# X\n\none\ntwo\nthree\n");
    repo.commitAll("add them");
    const from = repo.git("rev-parse", "HEAD").trim();

    mkdirSync(path.join(repo.root, "src/lib"));
    mkdirSync(path.join(repo.root, "notes"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.git("mv", "docs/x.md", "notes/x.md");

    repo.write(
      "src/lib/a.ts",
      'import { x } from "../x.ts";\n\nexport const a = x;\n'
    );

    repo.write("notes/x.md", "# X\n\none\ntwo\nfour\n");
    repo.commitAll("move them");

    return { from, to: repo.git("rev-parse", "HEAD").trim() };
  }

  test.each([
    {
      description: "pairs only the paths given",
      expected: [{ from: "src/a.ts", to: "src/lib/a.ts" }],
      paths: ["src/a.ts", "src/lib/a.ts"],
    },
    {
      description: "pairs nothing when given no path",
      expected: [],
      paths: [],
    },
    {
      description:
        "pairs every file when the paths don't fit on git's command line",
      expected: [
        { from: "docs/x.md", to: "notes/x.md" },
        { from: "src/a.ts", to: "src/lib/a.ts" },
      ],
      paths: ["src/a.ts", "src/lib/a.ts", `src/${"m".repeat(TOO_LONG)}.ts`],
    },
  ])("$description", ({ expected, paths }) => {
    // Given - a module and a Markdown file, each moved with one line changed
    const { from, to } = commitMoves();

    // When - listing the files moved between the two commits
    const listed = listSimilarRenames({ from, paths, repoRoot: repo.root, to });

    // Then - the pairs git found among those paths
    expect(listed).toStrictEqual({ isOk: true, value: expected });
  });
});
