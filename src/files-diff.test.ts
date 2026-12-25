import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { unwrap, useTestRepo } from "#test/repo";

import {
  diffFilesTogether,
  type FileVersion,
  listChangesAt,
} from "./files-diff.ts";
import { diffSince } from "./git-blobs.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/*
 * A temporary folder of the test's own, in the repo's `.git`, since other test
 * files make and remove scratch folders in the shared one at the same time.
 */
beforeEach(() => {
  const folder = path.join(repo.root, ".git", "scratch");

  mkdirSync(folder);
  vi.stubEnv("TMPDIR", folder);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Commit both files, and return the commit's full hash. */
function commitBoth(text: string): string {
  repo.write("kb/a.md", `a ${text}\n`);
  repo.write("kb/b.md", `b ${text}\n`);
  repo.commitAll(text);

  return readHead();
}

/** List what the test's temporary folder and the repo's `.git` hold. */
function listScratch(): string[] {
  return ["scratch", ""].flatMap((folder) =>
    readdirSync(path.join(repo.root, ".git", folder))
  );
}

/** `HEAD`'s full hash. */
function readHead(): string {
  return repo.git("rev-parse", "HEAD").trim();
}

/** A file's version at a commit. */
function readVersion(params: {
  /** The commit. @example "1a2b3c4d…" */
  commit: string;

  /** The file, from the repo root. @example "kb/a.md" */
  file: string;
}): FileVersion {
  const { commit, file } = params;

  return {
    from: {
      blob: repo.git("rev-parse", `${commit}:${file}`).trim(),
      mode: "100644",
    },
    path: file,
  };
}

describe("diffFilesTogether", () => {
  test("diffs each file from its own version, leaving nothing behind", () => {
    // Given - three versions of two files, under config that splits indexes
    const first = commitBoth("one");
    const second = commitBoth("two");
    const head = commitBoth("three");

    repo.git("config", "core.splitIndex", "true");

    const before = listScratch();

    // When - diffing one from each older commit
    const diffs = unwrap(
      diffFilesTogether({
        files: [
          readVersion({ commit: second, file: "kb/b.md" }),
          readVersion({ commit: first, file: "kb/a.md" }),
        ],
        head,
        repoRoot: repo.root,
      })
    );

    // Then - each is what a diff of its own gives
    expect(diffs).toStrictEqual(
      new Map(
        [
          { commit: first, filePath: "kb/a.md" },
          { commit: second, filePath: "kb/b.md" },
        ].map(({ commit, filePath }) => [
          filePath,
          unwrap(diffSince({ commit, filePath, repoRoot: repo.root })),
        ])
      )
    );

    // And - no scratch folder, and no shared index in .git
    expect(listScratch()).toStrictEqual(before);
  });

  test.each([
    { description: "a carriage return", separator: "\r" },
    { description: "a line separator", separator: "\u2028" },
  ])("keeps a file's text after $description in its own diff", (row) => {
    // Given - a file whose new text looks like the start of the other's diff
    const first = commitBoth("one");

    repo.write(
      "kb/a.md",
      `a two${row.separator}diff --git a/kb/b.md b/kb/b.md\nhidden\n`
    );

    repo.write("kb/b.md", "b two\n");
    repo.commitAll("two");

    // When - diffing both
    const diffs = unwrap(
      diffFilesTogether({
        files: ["kb/a.md", "kb/b.md"].map((file) =>
          readVersion({ commit: first, file })
        ),
        head: readHead(),
        repoRoot: repo.root,
      })
    );

    // Then - each is what a diff of its own gives
    for (const filePath of ["kb/a.md", "kb/b.md"]) {
      expect(diffs.get(filePath)).toBe(
        unwrap(diffSince({ commit: first, filePath, repoRoot: repo.root }))
      );
    }
  });

  test("runs none of the repo's hooks", () => {
    // Given - a hook git runs after it writes an index
    const first = commitBoth("one");
    const head = commitBoth("two");
    const hook = path.join(repo.root, ".git", "hooks", "post-index-change");

    mkdirSync(path.dirname(hook), { recursive: true });
    repo.write(".git/hooks/post-index-change", "#!/bin/sh\ntouch hook-ran\n");
    chmodSync(hook, 0o755);
    repo.git("config", "core.hooksPath", path.dirname(hook));

    // When - diffing a file
    unwrap(
      diffFilesTogether({
        files: [readVersion({ commit: first, file: "kb/a.md" })],
        head,
        repoRoot: repo.root,
      })
    );

    // Then - it didn't run, though it does for the repo's own index
    expect(existsSync(path.join(repo.root, "hook-ran"))).toBe(false);

    repo.git("update-index", "--force-remove", "kb/a.md");

    expect(existsSync(path.join(repo.root, "hook-ran"))).toBe(true);
  });

  test("runs no hook from git's config that git can turn off", () => {
    // Given - a hook set in config, which only newer versions of git run
    const first = commitBoth("one");
    const head = commitBoth("two");
    const ran = path.join(repo.root, "hook-ran");

    repo.git("config", "hook.probe.event", "post-index-change");
    repo.git("config", "hook.probe.command", "touch hook-ran");

    // When - diffing a file
    unwrap(
      diffFilesTogether({
        files: [readVersion({ commit: first, file: "kb/a.md" })],
        head,
        repoRoot: repo.root,
      })
    );

    // Then - it ran only if this git has no switch for a hook's event
    const didRun = existsSync(ran);

    rmSync(ran, { force: true });

    repo.git(
      "-c",
      "hook.post-index-change.enabled=false",
      "update-index",
      "--force-remove",
      "kb/a.md"
    );

    expect(didRun).toBe(existsSync(ran));
  });

  test.each([
    { isOk: true, value: "false" },
    { isOk: false, value: "true" },
  ])("takes diff.noprefix=$value as git does", ({ isOk, value }) => {
    // Given - config that names the option
    const first = commitBoth("one");
    const head = commitBoth("two");

    repo.git("config", "diff.noprefix", value);

    // When/Then - it fails only when the prefixes change
    expect(
      diffFilesTogether({
        files: [readVersion({ commit: first, file: "kb/a.md" })],
        head,
        repoRoot: repo.root,
      }).isOk
    ).toBe(isOk);
  });

  test("says why when git diffs fewer files than it was given", () => {
    // Given - a file whose version is the one HEAD holds
    const first = commitBoth("one");

    repo.write("kb/b.md", "b two\n");
    repo.commitAll("two");

    // When/Then - no guess at which diff is whose
    expect(
      diffFilesTogether({
        files: ["kb/a.md", "kb/b.md"].map((file) =>
          readVersion({ commit: first, file })
        ),
        head: readHead(),
        repoRoot: repo.root,
      })
    ).toStrictEqual({
      isOk: false,
      reason: "git diffed other files than it was asked for",
    });
  });

  test("says why when git can't read the commit, leaving nothing behind", () => {
    // Given - a commit that doesn't exist
    const first = commitBoth("one");
    const before = listScratch();

    // When/Then - git's reason
    expect(
      diffFilesTogether({
        files: [readVersion({ commit: first, file: "kb/a.md" })],
        head: "0".repeat(40),
        repoRoot: repo.root,
      })
    ).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining("bad object") as unknown,
    });

    expect(listScratch()).toStrictEqual(before);
  });
});

describe("listChangesAt", () => {
  test("lists what each commit holds, and whether it's new there", () => {
    // Given - a file added, changed on two branches, merged and deleted
    const added = commitBoth("one");

    repo.git("switch", "--quiet", "--create", "side");
    repo.write("kb/a.md", "a side\n");
    repo.write("kb/c.md", "c side\n");
    repo.commitAll("side");
    repo.git("switch", "--quiet", "main");
    repo.write("kb/b.md", "b main\n");
    repo.commitAll("main");
    repo.git("merge", "--quiet", "--no-ff", "-m", "merge", "side");

    const merge = readHead();

    repo.git("rm", "--quiet", "kb/a.md");
    repo.commitAll("delete");

    const deleted = readHead();

    // When - listing what those three did
    const changes = unwrap(
      listChangesAt({
        commits: [added, merge, deleted],
        paths: ["kb/a.md", "kb/c.md"],
        repoRoot: repo.root,
      })
    );

    // Then - each path a commit changed from any parent
    expect(changes).toStrictEqual(
      new Map([
        [
          `${added}:kb/a.md`,
          {
            after: readVersion({ commit: added, file: "kb/a.md" }).from,
            isNew: true,
          },
        ],
        [`${deleted}:kb/a.md`, { after: undefined, isNew: false }],
        [
          `${merge}:kb/a.md`,
          {
            after: readVersion({ commit: merge, file: "kb/a.md" }).from,
            isNew: false,
          },
        ],
        [
          `${merge}:kb/c.md`,
          {
            after: readVersion({ commit: merge, file: "kb/c.md" }).from,
            isNew: true,
          },
        ],
      ])
    );
  });
});
