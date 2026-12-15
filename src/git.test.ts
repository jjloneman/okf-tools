import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  checkCommittable,
  commitFiles,
  findRepoRoot,
  readBaseRef,
  readGitFailure,
} from "./git.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("checkCommittable", () => {
  test("accepts a tracked and an untracked file, staging neither", () => {
    // Given - a committed file changed, and a new one
    repo.write("docs/a.md", "a\n");
    repo.commitAll("add a");
    repo.write("docs/a.md", "a2\n");
    repo.write("docs/b.md", "b\n");

    // When - asking whether both can be committed
    const result = checkCommittable({
      filePaths: ["docs/a.md", "docs/b.md"],
      repoRoot: repo.root,
    });

    // Then - they can, and nothing is staged
    expect(result).toStrictEqual({ isOk: true, value: undefined });
    expect(repo.git("diff", "--cached", "--name-only")).toBe("");
  });

  test.each([
    { description: "a merge", name: "A merge", ref: "MERGE_HEAD" },
    {
      description: "a cherry-pick",
      name: "A cherry-pick",
      ref: "CHERRY_PICK_HEAD",
    },
  ])("refuses during $description", ({ name, ref }) => {
    // Given - the ref git leaves while one is in progress
    repo.write("docs/a.md", "a\n");
    repo.write(`.git/${ref}`, repo.git("rev-parse", "HEAD"));

    // When - asking whether a file can be committed alone
    const result = checkCommittable({
      filePaths: ["docs/a.md"],
      repoRoot: repo.root,
    });

    // Then - refused, naming what's in progress
    expect(result).toStrictEqual({
      isOk: false,
      reason: `${name} is in progress, and git won't commit only some files during one; finish or abort it first.`,
    });
  });

  test("refuses an ignored file, with git's reason", () => {
    // Given - a file git ignores
    repo.write(".gitignore", "docs/a.md\n");
    repo.write("docs/a.md", "a\n");

    // When - asking whether it can be committed
    const result = checkCommittable({
      filePaths: ["docs/a.md"],
      repoRoot: repo.root,
    });

    // Then - refused, naming it
    expect(result).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^git won't stage docs\/a\.md: The following paths are ignored/u
      ) as unknown,
    });
  });
});

describe("commitFiles", () => {
  test("commits only the named files", () => {
    // Given - two changed files
    repo.write("docs/a.md", "a\n");
    repo.write("docs/b.md", "b\n");

    // When - committing one
    const result = commitFiles({
      filePaths: ["docs/a.md"],
      message: "docs(docs): 📝 verify a",
      repoRoot: repo.root,
    });

    // Then - a commit holding only it
    expect(result).toStrictEqual({
      hash: expect.stringMatching(/^[0-9a-f]+$/u) as unknown,
      isOk: true,
    });

    expect(repo.git("show", "--name-only", "--format=%s", "HEAD")).toBe(
      "docs(docs): 📝 verify a\n\ndocs/a.md\n"
    );

    expect(repo.git("status", "--porcelain")).toBe("?? docs/b.md\n");
  });

  test("commits a record whose name holds glob characters, and only it", () => {
    // Given - a record named [ab].md, and an unrelated edit to a.md
    repo.write("docs/a.md", "a\n");
    repo.commitAll("add a");
    repo.write("docs/[ab].md", "glob\n");
    repo.write("docs/a.md", "unrelated edit\n");

    // When - committing the glob-named record
    commitFiles({
      filePaths: ["docs/[ab].md"],
      message: "x",
      repoRoot: repo.root,
    });

    // Then - it alone; a.md's edit stays uncommitted
    expect(repo.git("show", "--name-only", "--format=", "HEAD")).toBe(
      "docs/[ab].md\n"
    );

    expect(repo.git("status", "--porcelain")).toBe(" M docs/a.md\n");
  });

  test("keeps the hook's output when unstaging fails too", () => {
    // Given - a hook that breaks HEAD, so the reset that follows fails, then
    // fails
    repo.write("docs/a.md", "a\n");

    repo.installFailingHook({
      output: "hook says no",
      script: "echo broken > .git/HEAD",
    });

    // When - committing
    const result = commitFiles({
      filePaths: ["docs/a.md"],
      message: "x",
      repoRoot: repo.root,
    });

    // Then - the hook's output, not the reset's error
    expect(result).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("hook says no") as unknown,
    });
  });

  test("returns what the hook printed when the commit fails", () => {
    // Given - a pre-commit hook that fails
    repo.write("docs/a.md", "a\n");
    repo.installFailingHook({ output: "lint found 1 problem" });

    // When - committing
    const result = commitFiles({
      filePaths: ["docs/a.md"],
      message: "x",
      repoRoot: repo.root,
    });

    // Then - the hook's output
    expect(result).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("lint found 1 problem") as unknown,
    });

    // And - the file unstaged again, still on disk
    expect(repo.git("status", "--porcelain")).toBe("?? docs/\n");
  });
});

describe("findRepoRoot", () => {
  test("finds the root from a subdirectory", () => {
    // Given - a subdirectory
    repo.write("docs/a.md", "a\n");

    // When/Then - the root
    expect(findRepoRoot(`${repo.root}/docs`)).toStrictEqual({
      isOk: true,
      value: repo.root,
    });
  });

  test("says why outside a repo", () => {
    // Given - the filesystem root, which is in no repo
    // When/Then - git's own message
    expect(findRepoRoot("/")).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^Couldn't find the repo root: fatal: /u
      ) as unknown,
    });
  });
});

describe("readBaseRef", () => {
  test("reads the remote's default branch", () => {
    // Given - origin/HEAD pointing at trunk
    repo.git("update-ref", "refs/remotes/origin/trunk", "HEAD");

    repo.git(
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/trunk"
    );

    // When/Then - the remote-tracking ref
    expect(readBaseRef(repo.root)).toBe("origin/trunk");
  });

  test("falls back to origin/main when origin/HEAD isn't set", () => {
    // Given - a remote added after the fact: origin/main but no origin/HEAD
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");

    // When/Then - origin/main
    expect(readBaseRef(repo.root)).toBe("origin/main");
  });

  test("falls back to main without origin/HEAD", () => {
    // Given/When/Then - main
    expect(readBaseRef(repo.root)).toBe("main");
  });
});

describe("readGitFailure", () => {
  test("reads the fields an exec error carries with their types", () => {
    // Given - a code, status and stderr, a null signal, a Buffer stdout
    const error = Object.assign(new Error("failed"), {
      code: "ENOENT",
      signal: null,
      status: 128,
      stderr: "fatal",
      stdout: Buffer.from("x"),
    });

    // When/Then - the strings and the status, and undefined for the rest
    expect(readGitFailure(error)).toStrictEqual({
      code: "ENOENT",
      signal: undefined,
      status: 128,
      stderr: "fatal",
      stdout: undefined,
    });
  });

  test("reads nothing from a thrown non-Error", () => {
    // Given/When/Then - every field undefined
    expect(readGitFailure("failed")).toStrictEqual({
      code: undefined,
      signal: undefined,
      status: undefined,
      stderr: undefined,
      stdout: undefined,
    });
  });
});
