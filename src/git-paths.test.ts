import { execFileSync } from "node:child_process";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  listChangedPaths,
  listDirtyPaths,
  listIndexPaths,
  listWorkingPaths,
  readWorkingPaths,
} from "./git-paths.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("listDirtyPaths", () => {
  test("keeps only the files git sees as changed, in the given order", () => {
    // Given - one committed file, one edited after its commit, and a new one
    repo.write("a.md", "a\n");
    repo.write("b.md", "b\n");
    repo.commitAll("add");
    repo.write("b.md", "b2\n");
    repo.write("c.md", "c\n");

    // When - asking about all three
    const dirtyPaths = listDirtyPaths({
      filePaths: ["c.md", "a.md", "b.md"],
      repoRoot: repo.root,
    });

    // Then - the edited and the new one
    expect(dirtyPaths).toStrictEqual({ isOk: true, value: ["c.md", "b.md"] });
  });

  test("leaves out files HEAD doesn't have when told to skip new ones", () => {
    // Given - an edited file, an untracked one, a staged one, and one added
    // with intent to add
    repo.write("a.md", "a\n");
    repo.commitAll("add");
    repo.write("a.md", "a2\n");
    repo.write("b.md", "b\n");
    repo.write("c.md", "c\n");
    repo.git("add", "--", "c.md");
    repo.write("d.md", "d\n");
    repo.git("add", "--intent-to-add", "--", "d.md");

    // When - asking about all four, skipping new files
    const dirtyPaths = listDirtyPaths({
      filePaths: ["a.md", "b.md", "c.md", "d.md"],
      repoRoot: repo.root,
      shouldSkipNew: true,
    });

    // Then - only the edited one
    expect(dirtyPaths).toStrictEqual({ isOk: true, value: ["a.md"] });
  });
});

describe("listDirtyPaths and listChangedPaths, when git status fails", () => {
  test("both fail naming the paths and git's reason", () => {
    // Given - an index git can't read
    repo.write(".git/index", "garbage\n");

    // When - asking for the dirty and the changed paths
    const dirty = listDirtyPaths({ filePaths: ["a.md"], repoRoot: repo.root });
    const changed = listChangedPaths({
      bundleDirs: ["docs"],
      repoRoot: repo.root,
    });

    // Then - each names what it was reading
    const reason = ": fatal: .git/index: index file smaller than expected";

    expect({ changed, dirty }).toStrictEqual({
      changed: {
        isOk: false,
        reason: `Couldn't read git status for docs${reason}`,
      },
      dirty: {
        isOk: false,
        reason: `Couldn't read git status for a.md${reason}`,
      },
    });
  });
});

describe("listChangedPaths", () => {
  test("joins the branch diff with uncommitted and renamed files", () => {
    // Given - a record committed on a branch, a new file, and a staged rename
    repo.write("docs/old.md", "old\n");
    repo.commitAll("base");
    repo.git("checkout", "--quiet", "-b", "feature");
    repo.write("docs/branch.md", "branch\n");
    repo.commitAll("branch");
    repo.write("docs/new.md", "new\n");
    repo.git("mv", "docs/old.md", "docs/renamed.md");
    repo.write("other/ignored.md", "x\n");

    // When - listing the changes under docs
    const result = listChangedPaths({
      bundleDirs: ["docs"],
      repoRoot: repo.root,
    });

    // Then - the branch's, the new, and the renamed path, but not the origin
    expect(result).toMatchObject({
      isOk: true,
      value: { hasBranchDiff: true },
    });

    expect([...(result.isOk ? result.value.paths : [])].sort()).toStrictEqual([
      "docs/branch.md",
      "docs/new.md",
      "docs/renamed.md",
    ]);
  });

  test("diffs against origin's default branch, even with no local copy of it", () => {
    // Given - origin/main at the base, no local main, and a record on the
    // branch
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");

    repo.git(
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/main"
    );

    repo.git("checkout", "--quiet", "-b", "feature");
    repo.git("branch", "--delete", "--force", "main");
    repo.write("docs/branch.md", "branch\n");
    repo.commitAll("branch");

    // When - listing changes
    const result = listChangedPaths({
      bundleDirs: ["docs"],
      repoRoot: repo.root,
    });

    // Then - the branch's record, from the diff
    expect(result).toStrictEqual({
      isOk: true,
      value: {
        hasBranchDiff: true,
        paths: new Set(["docs/branch.md"]),
        statusPaths: new Set(),
      },
    });
  });

  test("skips the origin path of a rename marked in the second status column", () => {
    // Given - a committed record moved in the working tree, the new path
    // intent-to-add
    repo.write("docs/old.md", "same text\n");
    repo.commitAll("base");
    repo.git("mv", "--", "docs/old.md", "docs/new.md");
    repo.git("reset", "--quiet");
    repo.git("add", "--intent-to-add", "docs/new.md");

    // When - listing changes
    const result = listChangedPaths({
      bundleDirs: ["docs"],
      repoRoot: repo.root,
    });

    // Then - the new path, and not the old one read as a record
    expect(repo.git("status", "--porcelain")).toMatch(/^ R /u);

    expect(result.isOk && [...result.value.paths]).toStrictEqual([
      "docs/new.md",
    ]);
  });

  test("falls back to uncommitted changes when there is no base branch", () => {
    // Given - a repo whose only branch isn't main
    repo.git("branch", "--move", "main", "trunk");
    repo.write("docs/a.md", "a\n");

    // When - listing changes
    const result = listChangedPaths({
      bundleDirs: ["docs"],
      repoRoot: repo.root,
    });

    // Then - no branch diff, but the uncommitted file, new to HEAD
    expect(result).toStrictEqual({
      isOk: true,
      value: {
        hasBranchDiff: false,
        paths: new Set(["docs/a.md"]),
        statusPaths: new Set(),
      },
    });
  });

  test("reports only the files HEAD has as the working tree's status", () => {
    // Given - a committed record edited, and a new one beside it
    repo.write("docs/a.md", "a\n");
    repo.commitAll("add");
    repo.write("docs/a.md", "a2\n");
    repo.write("docs/b.md", "b\n");

    // When - listing changes
    const result = listChangedPaths({
      bundleDirs: ["docs"],
      repoRoot: repo.root,
    });

    // Then - both changed, only the edited one in the status
    expect(
      result.isOk && {
        paths: [...result.value.paths].sort(),
        statusPaths: [...result.value.statusPaths],
      }
    ).toStrictEqual({
      paths: ["docs/a.md", "docs/b.md"],
      statusPaths: ["docs/a.md"],
    });
  });
});

describe("listWorkingPaths", () => {
  test("lists tracked and untracked paths, but not ignored ones", () => {
    // Given - a committed file, an untracked one, and an ignored one
    repo.write(".gitignore", "build/\n");
    repo.write("docs/a.md", "a\n");
    repo.commitAll("add a");
    repo.write("docs/b.md", "b\n");
    repo.write("build/c.md", "c\n");

    // When - listing the working tree
    const workingPaths = listWorkingPaths(repo.root);

    // Then - all but the ignored one
    expect([...workingPaths].sort()).toStrictEqual([
      ".gitignore",
      "docs/a.md",
      "docs/b.md",
      "package.json",
    ]);
  });

  test("lists nothing when git can't be asked", () => {
    // Given/When - a folder that isn't a repo
    const workingPaths = listWorkingPaths("/");

    // Then - nothing
    expect(workingPaths).toStrictEqual([]);
  });
});

describe("readWorkingPaths", () => {
  test("lists each path git would track", () => {
    // Given - a committed file and an untracked one
    repo.write("docs/a.md", "a\n");
    repo.commitAll("add a");
    repo.write("docs/b.md", "b\n");

    // When - listing the working tree
    const listed = readWorkingPaths(repo.root);

    // Then - both, with the repo's package.json
    expect(listed.isOk && [...listed.value].sort()).toStrictEqual([
      "docs/a.md",
      "docs/b.md",
      "package.json",
    ]);
  });

  test("says why when git can't be asked", () => {
    // Given/When - a folder that isn't a repo
    const listed = readWorkingPaths("/");

    // Then - the reason, naming the listing
    expect(listed).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^Couldn't list the files git tracks: /u
      ) as unknown,
    });
  });
});

describe("listIndexPaths", () => {
  test("lists every path the index holds, spelled as it is", () => {
    // Given - a committed file, a staged one whose name starts with a space,
    // and an untracked one
    repo.write("docs/a.md", "a\n");
    repo.commitAll("add a");
    repo.write(" b.md", "b\n");
    repo.git("add", "--", " b.md");
    repo.write("c.md", "c\n");

    // When - listing the index
    const indexPaths = listIndexPaths(repo.root);

    // Then - the committed and the staged ones, untrimmed
    expect(indexPaths).toStrictEqual([" b.md", "docs/a.md", "package.json"]);
  });

  test("lists an index larger than Node's default output buffer", () => {
    // Given - more than 1 MiB of long paths staged, all for one blob
    const blob = repo.git("hash-object", "-w", "--", "package.json").trim();
    const folder = "x".repeat(200);
    const indexInfo = Array.from(
      { length: 6000 },
      (_, position) => `100644 ${blob}\t${folder}/${position}.md\n`
    ).join("");

    execFileSync("git", ["update-index", "--index-info"], {
      cwd: repo.root,
      input: indexInfo,
    });

    // When - listing the index
    const indexPaths = listIndexPaths(repo.root);

    // Then - every path
    expect(indexPaths).toHaveLength(6001);
  });

  test("is empty when git can't read the index", () => {
    // Given - an index git can't read
    repo.write(".git/index", "garbage\n");

    // When - listing the index
    const indexPaths = listIndexPaths(repo.root);

    // Then - nothing
    expect(indexPaths).toStrictEqual([]);
  });
});
