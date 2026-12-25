import { describe, expect, test } from "vitest";

import { unwrap, useTestRepo } from "#test/repo";

import { type FileHistory, listFileCommitsTogether } from "./file-commits.ts";
import { listFileCommits } from "./git-history.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** How many versions the tests wrote, so that no two are the same. */
let written = 0;

/** Commit a new version of each file, and return the commit's full hash. */
function change(...names: readonly string[]): string {
  for (const name of names) {
    written += 1;
    repo.write(name, `version ${String(written)}\n`);
  }

  repo.commitAll(`change ${names.join(", ")}`);

  return repo.git("rev-parse", "HEAD").trim();
}

/** Each file's commits, as reading its history alone gives them. */
function listAlone(files: readonly FileHistory[]): string[][] {
  return files.map(({ after, filePath }) =>
    unwrap(
      listFileCommits({
        filePath,
        from: after === undefined ? "HEAD" : `${after}^`,
        repoRoot: repo.root,
      })
    ).map(({ hash }) => hash)
  );
}

/** Each file's commits, read together. */
function listTogether(files: readonly FileHistory[]): string[][] {
  return listFileCommitsTogether({
    files,
    head: "HEAD",
    repoRoot: repo.root,
  }).map(({ commits }) => unwrap(commits).map(({ hash }) => hash));
}

describe("listFileCommitsTogether", () => {
  test("lists each file's own commits, from its own start", () => {
    // Given - two files and a folder, changed together and apart
    change("kb/a.md", "kb/b.md");
    change("kb/b.md", "kb/dir/c.md");

    const middle = change("kb/a.md", "kb/b.md");

    change("kb/a.md");
    change("kb/dir/d.md");

    const files = [
      { after: undefined, filePath: "kb/a.md" },
      { after: middle, filePath: "kb/a.md" },
      { after: middle, filePath: "kb/b.md" },
      { after: undefined, filePath: "kb/dir" },
    ];

    // When - reading them together
    const together = listTogether(files);

    // Then - what each one's history alone gives
    expect(together.map(({ length }) => length)).toStrictEqual([3, 1, 2, 2]);
    expect(together).toStrictEqual(listAlone(files));
  });

  test("keeps apart two names that differ only in Unicode form", () => {
    // Given - both forms changed apart, two files where the disk keeps both
    const files = ["NFC", "NFD"].map((form) => ({
      after: undefined,
      filePath: "kb/é.md".normalize(form),
    }));

    for (const { filePath } of files) {
      change(filePath);
    }

    // When/Then - what each one's history alone gives
    expect(listTogether(files)).toStrictEqual(listAlone(files));
  });

  test("reads each file's history alone when there's a merge", () => {
    // Given - a file changed the same way on two branches, then merged
    change("kb/a.md", "kb/b.md");
    repo.git("switch", "--quiet", "--create", "side");
    repo.write("kb/a.md", "same\n");
    repo.commitAll("side");
    repo.git("switch", "--quiet", "main");
    repo.write("kb/a.md", "same\n");
    repo.write("kb/b.md", "main\n");
    repo.commitAll("main");
    repo.git("merge", "--quiet", "--no-ff", "-m", "merge", "side");

    const files = [
      { after: undefined, filePath: "kb/a.md" },
      { after: undefined, filePath: "kb/b.md" },
    ];

    // When/Then - what each one's history alone gives
    expect(listTogether(files)).toStrictEqual(listAlone(files));
  });
});
