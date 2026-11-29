import { DateTime } from "luxon";
import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { record, useTestRepo } from "#test/repo";

import type { FileChange, UnseenCommits } from "./check-engine.ts";

import { readCheckedFile } from "./check-engine.ts";
import { readSourceHistory } from "./check-history.ts";
import { readSourcePaths } from "./source-rules.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** A record generated in 2026 that cites `src/a.ts`. */
const CITING = record([
  "type: Decision",
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
  "sources: [{ resource: ../src/a.ts }]",
]);

/** A record's unseen commits, each commit named by its subject. */
type NamedUnseen = {
  /**
   * Whether the record has an uncommitted re-stamp or sign-off.
   *
   * @example false
   */
  hasUncommittedStamp: boolean;

  /**
   * The subject of its last re-stamp or sign-off, when it has one.
   *
   * @example "add the record"
   */
  lastSeen: string | undefined;

  /** The subjects of its unseen commits, sorted. @example `["edit a"]` */
  unseen: string[];
};

/**
 * Commit everything in the scratch repo, authored and committed at a time,
 * as a rebase or a back-dated commit leaves it.
 */
function commitAt(params: {
  /** When it was authored and committed. @example "2026-10-05T15:00:00Z" */
  at: string;

  /** The commit message. @example "edit a" */
  message: string;
}): void {
  const { at, message } = params;

  repo.git("add", "--all");
  execFileSync("git", ["commit", "--quiet", "-m", message], {
    cwd: repo.root,
    env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** Name each of a record's unseen commits by its subject. */
function nameUnseen(unseen: UnseenCommits): NamedUnseen {
  const { hasUncommittedStamp, lastSeen } = unseen;

  return {
    hasUncommittedStamp,
    lastSeen: lastSeen === undefined ? undefined : readSubject(lastSeen.hash),
    unseen: [...unseen.unseen].map((hash) => readSubject(hash)).sort(),
  };
}

/** Read the history of records in the scratch repo, as `okf check` does. */
function readHistoryOf(params: {
  /**
   * Whether the branch has a commit for `git log` to read.
   *
   * @example false
   */
  hasHead?: boolean;

  /** The records, from the repo root. @example `["kb/a.md"]` */
  records: readonly string[];
}): {
  /**
   * Why git couldn't say, one line each.
   *
   * @example `["Couldn't read the history of kb/a.md: …"]`
   */
  failures: string[];

  /**
   * Each path's changes, by path from the repo root.
   *
   * @example `new Map([["src/a.ts", [{ at: 1790000000, commit: … }]]])`
   */
  history: ReadonlyMap<string, readonly FileChange[]>;

  /**
   * Each record's unseen commits, named, by its path from the repo root.
   *
   * @example `new Map([["kb/a.md", { lastSeen: "add the record", … }]])`
   */
  unseen: Map<string, NamedUnseen>;
} {
  const { hasHead = true, records } = params;
  const history = new Map<string, readonly FileChange[]>();
  const unseen = new Map<string, UnseenCommits>();
  const cited = records.map((filePath) => {
    const file = readCheckedFile({
      bundleDir: "kb",
      doesExist: (target) => existsSync(path.join(repo.root, target)),
      filePath,
      readChanges: (target) => history.get(target) ?? [],
      text: repo.read(filePath),
    });

    return { file, paths: readSourcePaths(file) };
  });
  const failures = readSourceHistory({
    cited,
    hasHead,
    history,
    repoRoot: repo.root,
    unseen,
  });

  return {
    failures,
    history,
    unseen: new Map(
      [...unseen].map(([filePath, commits]) => [filePath, nameUnseen(commits)])
    ),
  };
}

/** Read a commit's subject. */
function readSubject(hash: string): string {
  return repo.git("log", "-1", "--format=%s", hash).trim();
}

describe("readSourceHistory", () => {
  test("finds a source changed after its record was written, beside a record citing a URL", () => {
    // Given - a record, then its cited file changed, beside a record that
    // cites a URL
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.write(
      "kb/b.md",
      record([
        "type: Decision",
        "sources: [{ resource: https://example.com/a }]",
      ])
    );
    repo.commitAll("add the records");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");

    // When - reading their history
    const read = readHistoryOf({ records: ["kb/a.md", "kb/b.md"] });

    // Then - the source's commit is unseen, and the URL has no history
    expect(read.failures).toStrictEqual([]);
    expect(read.unseen).toStrictEqual(
      new Map([
        [
          "kb/a.md",
          {
            hasUncommittedStamp: false,
            lastSeen: "add the records",
            unseen: ["edit a"],
          },
        ],
      ])
    );
  });

  test("finds a source changed on a merged branch", () => {
    // Given - a record, then its cited file edited on a side branch merged
    // back with a merge commit
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");
    repo.git("switch", "--quiet", "main");
    repo.write("b.md", "b\n");
    repo.commitAll("add b");
    repo.git("merge", "--quiet", "--no-edit", "side");

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - the side branch's commit is unseen, as on a history with no
    // merge
    expect(read.failures).toStrictEqual([]);
    expect(read.unseen.get("kb/a.md")).toStrictEqual({
      hasUncommittedStamp: false,
      lastSeen: "add the record",
      unseen: ["edit a"],
    });
  });

  test("dates a source's commit by when it was committed, not authored", () => {
    // Given - a source's commit authored before its record's and committed
    // after it, as a rebase-merged commit lands
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/a.ts", "a2\n");
    repo.git("add", "--all");
    execFileSync("git", ["commit", "--quiet", "-m", "edit a"], {
      cwd: repo.root,
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: "2026-09-30T15:00:00Z",
        GIT_COMMITTER_DATE: "2026-10-02T15:00:00Z",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - the commit is unseen, and dated when it landed
    expect(read.history.get("src/a.ts")?.[0]?.at).toBe(
      DateTime.fromISO("2026-10-02T15:00:00Z").toSeconds()
    );
    expect(read.unseen.get("kb/a.md")?.unseen).toStrictEqual(["edit a"]);
  });

  test("finds nothing unseen for a source changed before its record's re-stamp, rebased to land after it", () => {
    // Given - a source's commit and then its record's re-stamp, both
    // committed after the re-stamp's time, as a rebase leaves them
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/a.ts", "a2\n");
    commitAt({ at: "2026-10-05T15:00:00Z", message: "edit a" });
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));
    commitAt({ at: "2026-10-05T15:00:01Z", message: "re-stamp the record" });

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - the re-stamp built on the source's commit
    expect(read.unseen.get("kb/a.md")).toStrictEqual({
      hasUncommittedStamp: false,
      lastSeen: "re-stamp the record",
      unseen: [],
    });
  });

  test("finds a source changed on a branch merged after its record's re-stamp", () => {
    // Given - a source changed on a side branch before its record's re-stamp
    // on main, then merged with a merge commit
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    commitAt({ at: "2026-09-01T15:00:00Z", message: "add the record" });
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("src/a.ts", "a2\n");
    commitAt({ at: "2026-09-02T15:00:00Z", message: "edit a" });
    repo.git("switch", "--quiet", "main");
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));
    commitAt({ at: "2026-10-03T15:00:00Z", message: "re-stamp the record" });
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "side");

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - the branch's commit is unseen, though it's older than the
    // re-stamp
    expect(read.unseen.get("kb/a.md")).toStrictEqual({
      hasUncommittedStamp: false,
      lastSeen: "re-stamp the record",
      unseen: ["edit a"],
    });
  });

  test.each([
    {
      description: "a cherry-pick",
      resume: ["cherry-pick", "--continue"],
      start: ["cherry-pick", "side"],
    },
    {
      description: "a rebase",
      resume: ["rebase", "--continue"],
      start: ["rebase", "--quiet", "main", "side"],
    },
  ])(
    "counts $description that re-stamps its record, during and after",
    ({ resume, start }) => {
      // Given - a record re-stamped on a side branch, beside a change that
      // conflicts with main's, after main changed its source; then the
      // re-stamp replayed onto main, stopped at the conflict
      repo.write("src/a.ts", "a\n");
      repo.write("notes.txt", "one\n");
      repo.write("kb/a.md", CITING);
      commitAt({ at: "2026-10-01T16:00:00Z", message: "add the record" });
      repo.git("switch", "--quiet", "-c", "side");
      repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));
      repo.write("notes.txt", "side\n");
      commitAt({ at: "2026-10-03T16:00:00Z", message: "re-stamp the record" });
      repo.git("switch", "--quiet", "main");
      repo.write("src/a.ts", "a2\n");
      repo.write("notes.txt", "main\n");
      commitAt({ at: "2026-10-02T15:00:00Z", message: "edit a" });
      expect(() => repo.git(...start)).toThrow(/conflict/iu);

      // When - reading its history while it's stopped, then once it's
      // resolved and committed
      const during = readHistoryOf({ records: ["kb/a.md"] });
      repo.write("notes.txt", "both\n");
      repo.git("add", "notes.txt");
      repo.git("-c", "core.editor=true", ...resume);
      const after = readHistoryOf({ records: ["kb/a.md"] });

      // Then - an uncommitted re-stamp while it's stopped, and the replayed
      // re-stamp, which follows the source's commit, after
      expect([
        during.unseen.get("kb/a.md"),
        after.unseen.get("kb/a.md"),
      ]).toStrictEqual([
        {
          hasUncommittedStamp: true,
          lastSeen: "add the record",
          unseen: ["edit a"],
        },
        {
          hasUncommittedStamp: false,
          lastSeen: "re-stamp the record",
          unseen: [],
        },
      ]);
    }
  );

  test("finds a source changed before a merge that took its record's re-stamp", () => {
    // Given - a record re-stamped on a side branch, after main changed its
    // source, merged into main with only the side's edit to the record
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    commitAt({ at: "2026-10-01T16:00:00Z", message: "add the record" });
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("kb/a.md", CITING.replace("2026-10-01", "2026-10-03"));
    commitAt({ at: "2026-10-03T16:00:00Z", message: "re-stamp the record" });
    repo.git("switch", "--quiet", "main");
    repo.write("src/a.ts", "a2\n");
    commitAt({ at: "2026-10-02T15:00:00Z", message: "edit a" });
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "side");

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - the source's commit is unseen, though it's older than the
    // re-stamp, since the merge only took the side's
    expect(read.unseen.get("kb/a.md")).toStrictEqual({
      hasUncommittedStamp: false,
      lastSeen: "re-stamp the record",
      unseen: ["edit a"],
    });
  });

  test("finds nothing unseen for a source changed before its record was signed off", () => {
    // Given - a record, its source changed, then the record signed off
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");
    repo.write(
      "kb/a.md",
      CITING.replace(
        "sources:",
        "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]\nsources:"
      )
    );
    repo.commitAll("sign the record off");

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - the sign-off is its last re-stamp, and saw the source's commit
    expect(read.unseen.get("kb/a.md")).toStrictEqual({
      hasUncommittedStamp: false,
      lastSeen: "sign the record off",
      unseen: [],
    });
  });

  test("records a source's uncommitted change, beside no unseen commit", () => {
    // Given - a record and its source, then the source changed and left
    // uncommitted
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/a.ts", "a2\n");

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - the change comes first in the source's history, with no
    // commit, and no commit is unseen, since it isn't one
    expect(
      read.history.get("src/a.ts")?.map(({ commit }) => commit?.hash)
    ).toStrictEqual([undefined, repo.git("rev-parse", "HEAD").trim()]);
    expect(read.unseen.get("kb/a.md")).toStrictEqual({
      hasUncommittedStamp: false,
      lastSeen: "add the record",
      unseen: [],
    });
  });

  test("says when a source's history can't be read", () => {
    // Given - a record whose source's history git has lost a tree of
    repo.write("src/a.ts", "a\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    const tree = repo.git("rev-parse", "HEAD^{tree}").trim();
    repo.write("b.md", "b\n");
    repo.commitAll("add b");
    rmSync(
      path.join(repo.root, ".git/objects", tree.slice(0, 2), tree.slice(2))
    );

    // When - reading its history
    const read = readHistoryOf({ records: ["kb/a.md"] });

    // Then - each path it couldn't read, and nothing to judge the record by
    expect(read.failures).toStrictEqual([
      expect.stringMatching(/^Couldn't read the history of kb\/a\.md: /u),
      expect.stringMatching(/^Couldn't read the history of src\/a\.ts: /u),
    ]);
    expect(read.unseen).toStrictEqual(new Map());
  });
});
