import { DateTime } from "luxon";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { DISK_SPELLING, useTestRepo } from "#test/repo";

import {
  listBranchCommits,
  listExactRenames,
  listPathChanges,
  listPathChangesTogether,
  listUnreachedCommits,
} from "./git-history.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("listBranchCommits", () => {
  test("lists the commits HEAD has that the base doesn't", () => {
    // Given - a branch with one commit past main
    const base = repo.git("rev-parse", "HEAD").trim();
    repo.git("switch", "--quiet", "-c", "edit");
    repo.write("a.md", "a\n");
    repo.commitAll("add a");
    const head = repo.git("rev-parse", "HEAD").trim();

    // When - listing the branch's commits, and those past a base git
    // doesn't have
    const commits = listBranchCommits({ base, repoRoot: repo.root });
    const unknown = listBranchCommits({
      base: "0".repeat(40),
      repoRoot: repo.root,
    });

    // Then - the one commit, and none
    expect({ commits, unknown }).toStrictEqual({
      commits: [head],
      unknown: [],
    });
  });
});

describe("listExactRenames", () => {
  test("lists the files renamed with no change since a commit", () => {
    // Given - files committed, then one renamed whole and committed, one
    // renamed whole and staged, one renamed and changed, one renamed with no
    // git mv, and one copied, with diff.relative set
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

    // When - listing the renames since the first commit, under a config
    // that writes paths from the folder git runs in
    const renames = listExactRenames({ commit: base, repoRoot: repo.root });

    // Then - the two whole renames git was told of, from the repo root
    expect(renames).toStrictEqual({
      isOk: true,
      value: [
        { from: "src/a.ts", to: "src/lib/a b.ts" },
        { from: "src/b.ts", to: "src/lib/b.ts" },
      ],
    });
  });

  test("says why when git can't read the commit", () => {
    // Given/When - a hash no commit has
    const renames = listExactRenames({
      commit: "0".repeat(40),
      repoRoot: repo.root,
    });

    // Then - git's reason, naming the commit
    expect(renames.isOk ? undefined : renames.reason).toMatch(
      /^Couldn't list the files renamed since 0{40}: \S/u
    );
  });
});

describe("listPathChanges", () => {
  test("dates a commit by when it was committed, not when it was authored", () => {
    // Given - a commit authored a day before it was committed, as a rebase
    // or a cherry-pick lands it
    repo.write("src/a.ts", "a\n");
    repo.git("add", "--all");
    execFileSync("git", ["commit", "--quiet", "-m", "add a"], {
      cwd: repo.root,
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: "2026-10-01T15:00:00Z",
        GIT_COMMITTER_DATE: "2026-10-02T15:00:00Z",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    // When - listing the file's changes
    const changes = listPathChanges({
      filePath: "src/a.ts",
      hasHead: true,
      repoRoot: repo.root,
    });

    // Then - the commit, dated by its committer time
    expect(changes).toMatchObject({
      isOk: true,
      value: {
        commits: [
          {
            committedAt: DateTime.fromISO("2026-10-02T15:00:00Z").toSeconds(),
          },
        ],
      },
    });
  });

  test("lists a folder's commits, newest first, and its uncommitted files", () => {
    // Given - two commits to a folder, one elsewhere, and an untracked file
    repo.write("src/a.ts", "a\n");
    repo.commitAll("add a");
    repo.write("b.md", "b\n");
    repo.commitAll("add b");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");
    repo.write("src/c.ts", "c\n");
    const log = repo
      .git("log", "--format=%H %h %ct %P", "-2", "--", "src")
      .trim()
      .split("\n")
      .map((line) => {
        const [hash, shortHash, committedAt, ...parents] = line.split(" ");

        return {
          committedAt: Number(committedAt),
          hash,
          parents: parents.filter(Boolean),
          shortHash,
        };
      });

    // When - listing the folder's changes
    const changes = listPathChanges({
      filePath: "src",
      hasHead: true,
      repoRoot: repo.root,
    });

    // Then - its two commits, and that it has uncommitted changes
    expect(changes).toStrictEqual({
      isOk: true,
      value: { commits: log, isDirty: true },
    });
  });

  test("lists no commits on a branch that has none", () => {
    // Given - a branch with no commit, and a clean file
    repo.git("update-ref", "-d", "HEAD");

    // When - listing a path's changes
    const changes = listPathChanges({
      filePath: "src/a.ts",
      hasHead: false,
      repoRoot: repo.root,
    });

    // Then - none
    expect(changes).toStrictEqual({
      isOk: true,
      value: { commits: [], isDirty: false },
    });
  });

  test("fails naming the path when git status fails", () => {
    // Given - an index git can't read
    repo.write(".git/index", "garbage\n");

    // When - listing a path's changes
    const changes = listPathChanges({
      filePath: "src/a.ts",
      hasHead: true,
      repoRoot: repo.root,
    });

    // Then - it names what it was reading
    expect(changes).toStrictEqual({
      isOk: false,
      reason:
        "Couldn't read git status for src/a.ts: fatal: .git/index: index file smaller than expected",
    });
  });

  test("fails naming the path when git log fails", () => {
    // Given - a history git has lost a tree of
    repo.write("src/a.ts", "a\n");
    repo.commitAll("add a");
    const tree = repo.git("rev-parse", "HEAD^{tree}").trim();
    repo.write("b.md", "b\n");
    repo.commitAll("add b");
    rmSync(
      path.join(repo.root, ".git/objects", tree.slice(0, 2), tree.slice(2))
    );

    // When - listing a path's changes
    const changes = listPathChanges({
      filePath: "src/a.ts",
      hasHead: true,
      repoRoot: repo.root,
    });

    // Then - it names the path
    expect(changes.isOk ? undefined : changes.reason).toMatch(
      /^Couldn't read the history of src\/a\.ts: /u
    );
  });
});

describe("listPathChangesTogether", () => {
  test("reads each path's changes as listPathChanges reads them alone", () => {
    // Given - a folder, a file beside a longer name, a deleted file, a file
    // renamed away in the index, an untracked one, another case, and a commit
    // that changes several of them at once
    repo.write("src/a.ts", "a\n");
    repo.write("src/ab.ts", "ab\n");
    repo.write("gone.md", "gone\n");
    repo.write("old.md", "old\n");
    repo.commitAll("add files");
    repo.write("src/a.ts", "a2\n");
    repo.write("b.md", "b\n");
    repo.commitAll("edit a, add b");
    rmSync(path.join(repo.root, "gone.md"));
    repo.commitAll("remove gone");
    repo.git("mv", "old.md", "new.md");
    repo.write("untracked.md", "u\n");
    const filePaths = [
      "src",
      "src/a",
      "src/a.ts",
      "b.md",
      "gone.md",
      "old.md",
      "new.md",
      "untracked.md",
      "SRC/a.ts",
      "missing.md",
    ];

    // When - reading them together, and each one alone
    const together = listPathChangesTogether({
      filePaths,
      hasHead: true,
      repoRoot: repo.root,
    });
    const alone = filePaths.map((filePath) => {
      const changes = listPathChanges({
        filePath,
        hasHead: true,
        repoRoot: repo.root,
      });

      return { changes: changes.isOk ? changes.value : changes, filePath };
    });

    // Then - the same changes for every path, and every commit in order
    expect(together).toStrictEqual({
      isOk: true,
      value: {
        order: repo.git("rev-list", "--max-count=3", "HEAD").trim().split("\n"),
        paths: alone,
      },
    });
  });

  test.skipIf(!DISK_SPELLING.isNormalizationInsensitive)(
    "matches a decomposed spelling, as git composes it on this disk",
    () => {
      // Given - a file committed and edited, named in its composed form
      repo.write("caf\u00e9.md", "cafe\n");
      repo.commitAll("add cafe");
      repo.write("caf\u00e9.md", "cafe2\n");
      const filePath = "cafe\u0301.md";

      // When - reading its decomposed spelling together, and alone
      const together = listPathChangesTogether({
        filePaths: [filePath],
        hasHead: true,
        repoRoot: repo.root,
      });
      const alone = listPathChanges({
        filePath,
        hasHead: true,
        repoRoot: repo.root,
      });

      // Then - the same commit and uncommitted change
      expect(together).toStrictEqual({
        isOk: true,
        value: {
          order: [repo.git("rev-parse", "HEAD").trim()],
          paths: [{ changes: alone.isOk ? alone.value : alone, filePath }],
        },
      });
      expect(alone).toMatchObject({ value: { isDirty: true } });
    }
  );

  test("reads no commits on a branch that has none", () => {
    // Given - a branch with no commit, and an untracked file
    repo.git("update-ref", "-d", "HEAD");
    repo.write("src/a.ts", "a\n");

    // When - reading two paths' changes
    const changes = listPathChangesTogether({
      filePaths: ["src/a.ts", "b.md"],
      hasHead: false,
      repoRoot: repo.root,
    });

    // Then - no commits, and the untracked one
    expect(changes).toStrictEqual({
      isOk: true,
      value: {
        order: [],
        paths: [
          { changes: { commits: [], isDirty: true }, filePath: "src/a.ts" },
          { changes: { commits: [], isDirty: false }, filePath: "b.md" },
        ],
      },
    });
  });

  test("fails on a history with a merge", () => {
    // Given - a side branch merged back with a merge commit
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("src/a.ts", "a\n");
    repo.commitAll("add a");
    repo.git("switch", "--quiet", "main");
    repo.write("b.md", "b\n");
    repo.commitAll("add b");
    repo.git("merge", "--quiet", "--no-edit", "side");

    // When - reading a path's changes
    const changes = listPathChangesTogether({
      filePaths: ["src/a.ts"],
      hasHead: true,
      repoRoot: repo.root,
    });

    // Then - it fails, so its caller reads each path alone
    expect(changes).toStrictEqual({
      isOk: false,
      reason: "Couldn't rule out a merge in the history.",
    });
  });

  test("fails naming the paths when git status fails", () => {
    // Given - an index git can't read
    repo.write(".git/index", "garbage\n");

    // When - reading two paths' changes
    const changes = listPathChangesTogether({
      filePaths: ["src/a.ts", "b.md"],
      hasHead: true,
      repoRoot: repo.root,
    });

    // Then - it names what it was reading
    expect(changes).toStrictEqual({
      isOk: false,
      reason:
        "Couldn't read git status for src/a.ts, b.md: fatal: .git/index: index file smaller than expected",
    });
  });

  test("fails naming the paths when git log fails", () => {
    // Given - a history git has lost a tree of
    repo.write("src/a.ts", "a\n");
    repo.commitAll("add a");
    const tree = repo.git("rev-parse", "HEAD^{tree}").trim();
    repo.write("b.md", "b\n");
    repo.commitAll("add b");
    rmSync(
      path.join(repo.root, ".git/objects", tree.slice(0, 2), tree.slice(2))
    );

    // When - reading two paths' changes
    const changes = listPathChangesTogether({
      filePaths: ["src/a.ts", "b.md"],
      hasHead: true,
      repoRoot: repo.root,
    });

    // Then - it names the paths
    expect(changes.isOk ? undefined : changes.reason).toMatch(
      /^Couldn't read the history of src\/a\.ts, b\.md: /u
    );
  });
});

describe("listUnreachedCommits", () => {
  test("lists the commits no other given commit has in its history", () => {
    // Given - a main line, and a side branch off its first commit, merged
    // back
    repo.write("a.md", "a\n");
    repo.commitAll("add a");
    const first = repo.git("rev-parse", "HEAD").trim();
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("b.md", "b\n");
    repo.commitAll("add b");
    const side = repo.git("rev-parse", "HEAD").trim();
    repo.git("switch", "--quiet", "main");
    repo.write("c.md", "c\n");
    repo.commitAll("add c");
    const main = repo.git("rev-parse", "HEAD").trim();
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "side");
    const merge = repo.git("rev-parse", "HEAD").trim();

    // When - asking which of them main's commit reaches
    const unreached = listUnreachedCommits({
      commits: [first, side, main, merge],
      from: [main],
      repoRoot: repo.root,
    });

    // Then - the side branch's commit and the merge, but not main's commit
    // or its ancestor
    expect(unreached).toStrictEqual({
      isOk: true,
      value: new Set([merge, side]),
    });
  });

  test("says why when git can't read a commit", () => {
    // Given - a hash no commit has
    repo.write("a.md", "a\n");
    repo.commitAll("add a");
    const head = repo.git("rev-parse", "HEAD").trim();

    // When - asking whether the commit reaches it
    const unreached = listUnreachedCommits({
      commits: ["0".repeat(40)],
      from: [head],
      repoRoot: repo.root,
    });

    // Then - git's reason
    expect(unreached.isOk ? undefined : unreached.reason).toMatch(/\S/u);
  });
});
