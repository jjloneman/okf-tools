import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";
import { CITING } from "#test/source-history";

import {
  readCheckedFile,
  type StampCommit,
  type UnseenCommits,
} from "./check-file.ts";
import { markComparedStamps } from "./last-stamp.ts";

/** The current test's scratch repo. */
const { repo } = useTestRepo();

/** The current test's commits: a root, then one on each of two branches. */
let commits: {
  /** The commit on `main`. @example `{ hash: "1a2b…", … }` */
  main: StampCommit;

  /** The commit both start from. @example `{ hash: "5e6f…", … }` */
  root: StampCommit;

  /** The commit on `side`. @example `{ hash: "9a8b…", … }` */
  side: StampCommit;
};

beforeEach(() => {
  const root = readHead();
  repo.git("switch", "--quiet", "--create", "side");
  repo.write("side.txt", "side\n");
  repo.commitAll("side");
  const side = readHead();
  repo.git("switch", "--quiet", "main");
  repo.write("main.txt", "main\n");
  repo.commitAll("main");

  commits = { main: readHead(), root, side };
});

/** Mark one record's compared re-stamp. */
function mark(params: {
  /** The re-stamps `HEAD`'s stamp rests on. @example `[commits.main]` */
  carried: readonly StampCommit[];

  /** The folder git runs in. @example "/repo/missing" */
  repoRoot?: string;

  /** The record's re-stamps. @example `[commits.main, commits.root]` */
  restamps: readonly StampCommit[];

  /** Its source's commits, unseen. @example `[commits.main]` */
  unseen?: readonly StampCommit[];
}): {
  /** Its compared re-stamp. @example `commits.main` */
  comparedStamp: StampCommit | undefined;

  /** Why git couldn't say. @example `[]` */
  failures: string[];
} {
  const {
    carried,
    repoRoot = repo.root,
    restamps,
    unseen: changed = [commits.main],
  } = params;
  const file = readCheckedFile({
    bundleDir: "kb",
    doesExist: () => true,
    filePath: "kb/a.md",
    readChanges: () => changed.map((commit) => ({ at: 0, commit })),
    text: CITING,
  });
  const unseen = new Map<string, UnseenCommits>([
    [
      "kb/a.md",
      {
        comparedStamp: undefined,
        hasUncommittedStamp: false,
        importOnlyPaths: new Set(),
        importOnlyRenames: new Set(),
        lastSeen: restamps[0],
        renamedPaths: new Map(),
        restamps: restamps.map(({ hash }) => hash),
        splitOrigins: new Map(),
        splitPaths: new Set(),
        splitTargets: new Map(),
        unseen: new Set(changed.map(({ hash }) => hash)),
      },
    ],
  ]);
  const failures = markComparedStamps({
    carried: new Map([["kb/a.md", carried]]),
    cited: [{ file, paths: ["src/a.ts"] }],
    repoRoot,
    unseen,
  });

  return { comparedStamp: unseen.get("kb/a.md")?.comparedStamp, failures };
}

/** Read `HEAD` as a re-stamp of the record. */
function readHead(): StampCommit {
  const hash = repo.git("rev-parse", "HEAD").trim();

  return { hash, path: "kb/a.md", shortHash: hash.slice(0, 7) };
}

describe("markComparedStamps", () => {
  test("takes the re-stamp that has every other in its history", () => {
    // Given - two re-stamps, one after the other, listed oldest first
    const { main, root } = commits;

    // When - marking the record
    const marked = mark({ carried: [main], restamps: [root, main] });

    // Then - the later one
    expect(marked).toStrictEqual({ comparedStamp: main, failures: [] });
  });

  test("takes none when HEAD's stamp doesn't rest on it", () => {
    // Given - two re-stamps, HEAD resting only on the earlier
    const { main, root } = commits;

    // When - marking the record
    const marked = mark({ carried: [root], restamps: [main, root] });

    // Then - none
    expect(marked).toStrictEqual({ comparedStamp: undefined, failures: [] });
  });

  test("takes none when two never saw each other", () => {
    // Given - a re-stamp on each branch
    const { main, side } = commits;

    // When - marking the record
    const marked = mark({ carried: [main, side], restamps: [main, side] });

    // Then - none
    expect(marked).toStrictEqual({ comparedStamp: undefined, failures: [] });
  });

  test.each([
    {
      description: "a record with one re-stamp",
      expected: true,
      pick: () => ({ carried: [commits.main], restamps: [commits.main] }),
    },
    {
      description: "a record HEAD's stamp rests on no re-stamp of",
      expected: false,
      pick: () => ({ carried: [], restamps: [commits.main, commits.root] }),
    },
    {
      description: "a record with no source that changed",
      expected: false,
      pick: () => ({
        carried: [commits.main],
        restamps: [commits.main, commits.root],
        unseen: [],
      }),
    },
  ])("asks git nothing for $description", ({ expected, pick }) => {
    // Given - a folder git can't run in
    const repoRoot = path.join(repo.root, "missing");

    // When - marking the record
    const marked = mark({ ...pick(), repoRoot });

    // Then - no failure, so git wasn't run
    expect(marked).toStrictEqual({
      comparedStamp: expected ? commits.main : undefined,
      failures: [],
    });
  });

  test("says why git couldn't tell", () => {
    // Given - two re-stamps, and a folder git can't run in
    const { main, root } = commits;

    // When - marking the record
    const { comparedStamp, failures } = mark({
      carried: [main],
      repoRoot: path.join(repo.root, "missing"),
      restamps: [main, root],
    });

    // Then - git's reason, and what the rules do without it
    expect(comparedStamp).toBeUndefined();

    expect(failures).toHaveLength(1);

    expect(failures[0]).toMatch(
      /^Couldn't tell which re-stamp or sign-off of kb\/a\.md saw the others: /u
    );

    expect(failures[0]).toMatch(
      /; T006 to T008 judge its renamed and split sources as changed\.$/u
    );
  });
});
