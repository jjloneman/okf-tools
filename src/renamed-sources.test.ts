import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { readRenamed as readHistory } from "#test/renamed-sources";
import { useTestRepo } from "#test/repo";
import { CITING, CITING_NEW } from "#test/source-history";

import {
  type FileChange,
  readCheckedFile,
  type UnseenCommits,
} from "./check-file.ts";
import { readWorkingTree } from "./git-renames.ts";
import { markRenamedPaths } from "./renamed-sources.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A cited path's history once git removed it, uncommitted. */
const GONE_HISTORY: readonly FileChange[] = [{ at: 0, commit: undefined }];

/** A module the record cites. */
const MODULE = "export const a = 1;\n";

/**
 * Commit the record citing `src/a.ts` beside the file, then rename the file
 * whole with `git mv` and commit that, as a later change lands.
 */
function commitRename(): void {
  repo.write("src/a.ts", MODULE);
  repo.write("kb/a.md", CITING);
  repo.commitAll("add the record");
  mkdirSync(path.join(repo.root, "src/lib"));
  repo.git("mv", "src/a.ts", "src/lib/a.ts");
  repo.commitAll("move a");
}

/**
 * Read the history of records in the scratch repo, as `okf check` does,
 * and say which cited paths each had renamed, sorted.
 */
function readRenamed(records: readonly string[]): {
  /** Why git couldn't say, one line each. @example `[]` */
  failures: string[];

  /**
   * Each record's renamed paths, as `from -> to`.
   *
   * @example `new Map([["kb/a.md", ["src/a.ts -> src/lib/a.ts"]]])`
   */
  renamed: Map<string, string[]>;
} {
  const { failures, renamed } = readHistory({ records, repo });

  return { failures, renamed };
}

describe("markRenamedPaths", () => {
  test("marks a cited file renamed with no change, before and after", () => {
    // Given - a record, then its cited file renamed whole
    commitRename();

    // When - reading its history, then again once it cites the new path,
    // uncommitted and then committed, with no re-stamp
    const gone = readRenamed(["kb/a.md"]);
    repo.write("kb/a.md", CITING_NEW);
    const cited = readRenamed(["kb/a.md"]);
    repo.commitAll("cite the new path");
    const committed = readRenamed(["kb/a.md"]);

    // Then - each time, the old path's new name
    const expected = {
      failures: [],
      renamed: new Map([["kb/a.md", ["src/a.ts -> src/lib/a.ts"]]]),
    };

    expect(gone).toStrictEqual(expected);
    expect(cited).toStrictEqual(expected);
    expect(committed).toStrictEqual(expected);
  });

  test("marks a rename staged with git mv, before and after the fix", () => {
    // Given - a record, then its cited file moved with git mv, uncommitted
    repo.write("src/a.ts", MODULE);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");

    // When - reading its history, then again once it cites the new path
    const gone = readRenamed(["kb/a.md"]);
    repo.write("kb/a.md", CITING_NEW);
    const cited = readRenamed(["kb/a.md"]);

    // Then - both times, the old path's new name
    const expected = {
      failures: [],
      renamed: new Map([["kb/a.md", ["src/a.ts -> src/lib/a.ts"]]]),
    };

    expect(gone).toStrictEqual(expected);
    expect(cited).toStrictEqual(expected);
  });

  test("marks a rename to a name an older file had", () => {
    // Given - a file at the new name, removed before the record, then the
    // cited file renamed to that name, and the record citing it there
    repo.write("src/lib/a.ts", "export const old = 1;\n");
    repo.commitAll("add the old file");
    repo.git("rm", "--quiet", "src/lib/a.ts");
    repo.write("src/a.ts", MODULE);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");
    repo.write("kb/a.md", CITING_NEW);

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - the rename, though the name's history holds seen commits
    expect(renamed.get("kb/a.md")).toStrictEqual(["src/a.ts -> src/lib/a.ts"]);
  });

  test("reads no rename in a history with a merge", () => {
    // Given - a record, a merged branch, then its cited file renamed whole
    repo.write("src/a.ts", MODULE);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("src/b.ts", "export const b = 1;\n");
    repo.commitAll("add b");
    repo.git("switch", "--quiet", "main");
    repo.write("src/c.ts", "export const c = 1;\n");
    repo.commitAll("add c");
    repo.git("merge", "--quiet", "--no-edit", "side");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - another re-stamp may have seen another version, so none
    expect(renamed.get("kb/a.md")).toStrictEqual([]);
  });

  test("marks each record that shares a re-stamp", () => {
    // Given - two records committed together, then their file renamed
    repo.write("kb/b.md", CITING);
    commitRename();

    // When - reading both
    const { renamed } = readRenamed(["kb/a.md", "kb/b.md"]);

    // Then - both see the rename
    expect(renamed).toStrictEqual(
      new Map([
        ["kb/a.md", ["src/a.ts -> src/lib/a.ts"]],
        ["kb/b.md", ["src/a.ts -> src/lib/a.ts"]],
      ])
    );
  });

  test("marks each record re-stamped at another commit", () => {
    // Given - two records committed apart, then their file renamed
    repo.write("src/a.ts", MODULE);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add a record");
    repo.write("kb/b.md", CITING);
    repo.commitAll("add another record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");

    // When - reading both
    const { renamed } = readRenamed(["kb/a.md", "kb/b.md"]);

    // Then - both see the rename
    expect(renamed).toStrictEqual(
      new Map([
        ["kb/a.md", ["src/a.ts -> src/lib/a.ts"]],
        ["kb/b.md", ["src/a.ts -> src/lib/a.ts"]],
      ])
    );
  });

  test("marks a committed rename renamed again in the working tree", () => {
    // Given - a record, its cited file renamed and committed, then moved
    // again with git mv, uncommitted
    commitRename();
    mkdirSync(path.join(repo.root, "src/lib2"));
    repo.git("mv", "src/lib/a.ts", "src/lib2/a.ts");

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - from the path it cited to the newest
    expect(renamed.get("kb/a.md")).toStrictEqual(["src/a.ts -> src/lib2/a.ts"]);
  });

  test("marks a rename in the working tree after later commits", () => {
    // Given - a record, another commit, then its cited file moved with git
    // mv, uncommitted
    repo.write("src/a.ts", MODULE);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/b.ts", "export const b = 1;\n");
    repo.commitAll("add b");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - the rename, though HEAD isn't the record's re-stamp
    expect(renamed.get("kb/a.md")).toStrictEqual(["src/a.ts -> src/lib/a.ts"]);
  });

  test.each([
    {
      change: () => {
        repo.git("mv", "src/lib/a.ts", "src/a.ts");
      },
      description: "undone in the working tree",
    },
    {
      change: () => {
        repo.write("src/a.ts", "export const a = 2;\n");
        repo.git("add", "src/a.ts");
      },
      description: "whose old path is added back in the working tree",
    },
  ])("doesn't mark a rename $description", ({ change }) => {
    /*
     * Given - a record citing two files, one renamed and one deleted in a
     * commit, then the old path back, uncommitted, so the gone file still
     * sends the record through the diffs
     */
    repo.write("src/a.ts", MODULE);
    repo.write("src/b.ts", "export const b = 1;\n");

    repo.write(
      "kb/a.md",
      CITING.replace(
        "[{ resource: ../src/a.ts }]",
        "[{ resource: ../src/a.ts }, { resource: ../src/b.ts }]"
      )
    );

    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.git("rm", "--quiet", "src/b.ts");
    repo.commitAll("move a, remove b");
    change();

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - the committed rename isn't followed, since the old path is back
    expect(renamed.get("kb/a.md")).toStrictEqual([]);
  });

  test.each([
    {
      change: () => {
        repo.write("src/lib/a.ts", "export const a = 2;\n");
        repo.commitAll("change a");
      },
      description: "changed after the rename",
    },
    {
      change: () => {
        repo.write("src/lib/a.ts", "export const a = 2;\n");
      },
      description: "with uncommitted changes",
    },
    {
      change: () => {
        repo.git("mv", "src/lib/a.ts", "src/a.ts");
        repo.commitAll("move a back");
        repo.write("src/a.ts", "export const a = 2;\n");
        repo.commitAll("change a");
      },
      description: "moved back and changed",
    },
  ])("doesn't mark a file $description", ({ change }) => {
    // Given - a record, then its cited file renamed, then changed
    commitRename();
    change();

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - the change counts
    expect(renamed.get("kb/a.md")).toStrictEqual([]);
  });

  test("doesn't mark a path the record didn't cite when it was re-stamped", () => {
    // Given - a record citing another file, then a file renamed, then the
    // record pointed at it without a re-stamp
    repo.write("src/b.ts", "export const b = 1;\n");
    repo.write("kb/a.md", CITING.replace("../src/a.ts", "../src/b.ts"));
    repo.write("src/a.ts", MODULE);
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");
    repo.write("kb/a.md", CITING_NEW);

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - the rename isn't one the record saw
    expect(renamed.get("kb/a.md")).toStrictEqual([]);
  });

  test("reads no rename for a record whose sources are all as it saw them", () => {
    // Given - a record, then a rename of a file it doesn't cite
    repo.write("src/a.ts", MODULE);
    repo.write("src/b.ts", "export const b = 1;\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("mv", "src/b.ts", "src/c.ts");
    repo.commitAll("move b");

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - nothing to follow
    expect(renamed.get("kb/a.md")).toStrictEqual([]);
  });

  test("reads nothing for a gone path git history never had", () => {
    // Given - a record citing a path that never existed, at a commit git
    // doesn't have, so any read would fail
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => false,
      filePath: "kb/a.md",
      text: CITING,
    });
    const unseen = new Map([["kb/a.md", unseenAt({ hash: "0".repeat(40) })]]);

    // When - marking its renamed paths
    const failures = markRenamedPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: true,
      readSinceHead: () => readWorkingTree(repo.root),
      repoRoot: repo.root,
      unseen,
    });

    // Then - no git run, so nothing failed
    expect(failures).toStrictEqual([]);
  });

  test("reads no rename for a record no commit re-stamped", () => {
    // Given - a record not committed yet, citing a file that's gone
    repo.write("kb/a.md", CITING);

    // When - reading its history
    const { renamed } = readRenamed(["kb/a.md"]);

    // Then - nothing to compare with
    expect(renamed.get("kb/a.md")).toStrictEqual([]);
  });

  test("says why git couldn't diff a record's re-stamp", () => {
    // Given - a record whose newest re-stamp git doesn't have
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => false,
      filePath: "kb/a.md",
      readChanges: () => GONE_HISTORY,
      text: CITING,
    });
    const unseen = new Map([["kb/a.md", unseenAt({ hash: "0".repeat(40) })]]);

    // When - marking its renamed paths
    const failures = markRenamedPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: true,
      readSinceHead: () => readWorkingTree(repo.root),
      repoRoot: repo.root,
      unseen,
    });

    // Then - git's reason, and the record keeps its findings
    const question = String.raw`^Couldn't tell which sources of kb\/a\.md`;
    const change = String.raw` were renamed:`;
    const cause = String.raw` Couldn't list the files renamed since 0{40}:`;
    const fallback = String.raw` .+; T006 to T008 judge them as before\.$`;

    expect(failures).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${question}${change}${cause}${fallback}`, "su")
      ),
    ]);

    expect(unseen.get("kb/a.md")?.renamedPaths).toStrictEqual(new Map());
  });

  const failure = String.raw`Couldn't list the files renamed`;
  const scope = String.raw` in the working tree`;
  const since = String.raw` since [\da-f]{40}: `;

  test.each([
    {
      break: () => {
        repo.git("switch", "--quiet", "--orphan", "empty");
      },
      description: "HEAD",
      pattern: /Couldn't read HEAD's commit: /u,
    },
    {
      break: () => {
        writeFileSync(path.join(repo.root, ".git/index"), "not an index\n");
      },
      description: "the working tree",
      pattern: new RegExp(String.raw`${failure}${scope}${since}`, "u"),
    },
  ])(
    "says why git couldn't read $description",
    ({ break: breakRepo, pattern }) => {
      // Given - a record whose cited file is gone, in a repo git can't diff
      const file = readCheckedFile({
        bundleDir: "kb",
        doesExist: () => false,
        filePath: "kb/a.md",
        readChanges: () => GONE_HISTORY,
        text: CITING,
      });
      const unseen = new Map([["kb/a.md", unseenAt({ hash: "0".repeat(40) })]]);
      breakRepo();

      // When - marking its renamed paths
      const failures = markRenamedPaths({
        cited: [{ file, paths: ["src/a.ts"] }],
        isLinear: true,
        readSinceHead: () => readWorkingTree(repo.root),
        repoRoot: repo.root,
        unseen,
      });

      // Then - git's reason, and the record keeps its findings
      expect(failures).toStrictEqual([expect.stringMatching(pattern)]);
      expect(unseen.get("kb/a.md")?.renamedPaths).toStrictEqual(new Map());
    }
  );

  test("reads no rename when the commit doesn't hold the record", () => {
    // Given - a commit that renamed a file, but holds no record
    repo.write("src/a.ts", MODULE);
    repo.commitAll("add a");
    const commit = repo.git("rev-parse", "HEAD").trim();
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.commitAll("move a");
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => false,
      filePath: "kb/a.md",
      readChanges: () => GONE_HISTORY,
      text: CITING,
    });
    const unseen = new Map([["kb/a.md", unseenAt({ hash: commit })]]);

    // When - marking its renamed paths
    const failures = markRenamedPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: true,
      readSinceHead: () => readWorkingTree(repo.root),
      repoRoot: repo.root,
      unseen,
    });

    // Then - it cited nothing then, so nothing is followed
    expect(failures).toStrictEqual([]);
    expect(unseen.get("kb/a.md")?.renamedPaths).toStrictEqual(new Map());
  });

  test("says why git couldn't read the records", () => {
    // Given - records in a folder that isn't a repo
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => false,
      filePath: "kb/a.md",
      readChanges: () => GONE_HISTORY,
      text: CITING,
    });
    const unseen = new Map([["kb/a.md", unseenAt({ hash: "0".repeat(40) })]]);

    // When - marking their renamed paths
    const failures = markRenamedPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: true,
      readSinceHead: () => readWorkingTree(path.join(repo.root, "missing")),
      repoRoot: path.join(repo.root, "missing"),
      unseen,
    });

    // Then - one line a record
    const question = String.raw`^Couldn't tell which sources of kb\/a\.md`;
    const change = String.raw` were renamed:`;
    const fallback = String.raw` .+; T006 to T008 judge them as before\.$`;

    expect(failures).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${question}${change}${fallback}`, "su")
      ),
    ]);
  });

  test("skips a record whose path has a line break", () => {
    // Given - a record git can't name
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: () => false,
      filePath: "kb/a\nb.md",
      readChanges: () => GONE_HISTORY,
      text: CITING,
    });
    const unseen = new Map([
      ["kb/a\nb.md", unseenAt({ hash: "0".repeat(40), path: "kb/a\nb.md" })],
    ]);

    // When - marking its renamed paths
    const failures = markRenamedPaths({
      cited: [{ file, paths: ["src/a.ts"] }],
      isLinear: true,
      readSinceHead: () => readWorkingTree(repo.root),
      repoRoot: repo.root,
      unseen,
    });

    // Then - nothing read, and nothing said
    expect(failures).toStrictEqual([]);
    expect(unseen.get("kb/a\nb.md")?.renamedPaths).toStrictEqual(new Map());
  });
});

/** A record's unseen commits, re-stamped last at a commit, with none unseen. */
function unseenAt(params: {
  /** The commit's full hash. @example "0000000…" */
  hash: string;

  /** The record's path there. @example "kb/a.md" */
  path?: string;
}): UnseenCommits {
  const { hash, path: heldPath = "kb/a.md" } = params;

  return {
    hasUncommittedStamp: false,
    importOnlyPaths: new Set(),
    importOnlyRenames: new Set(),
    lastSeen: { hash, path: heldPath, shortHash: hash.slice(0, 7) },
    renamedPaths: new Map(),
    restamps: [hash],
    splitOrigins: new Map(),
    splitPaths: new Set(),
    splitTargets: new Map(),
    unseen: new Set(),
  };
}
