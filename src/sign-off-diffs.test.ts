import { chmodSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { dashboardRecord, SECOND_SIGNER } from "#test/dashboard";
import { useTestRepo, VERIFIED_BY } from "#test/repo";

import type { Outcome } from "./outcome.ts";

import { readSignOffDiff, type SignOffDiff } from "./sign-off-diff.ts";
import { readSignOffDiffs, type SignedRecord } from "./sign-off-diffs.ts";

/** The git commands each test's reads started, and one to fail. */
const { git } = vi.hoisted(() => {
  /** What the wrapped `execFileSync` saw, and what it fails. */
  const holder: {
    /** Each git command's name, in order. @example ["log", "diff"] */
    commands: string[];

    /** The command to fail once, if any. @example `{ command: "log" }` */
    failing:
      | {
          /** Fail it only once this one has run. @example "diff-tree" */
          after?: string;

          /** The command. @example "cat-file" */
          command: string;
        }
      | undefined;
  } = { commands: [], failing: undefined };

  return { git: holder };
});

// Runs git for real, and fails one command as no real test machine would.
vi.mock(import("node:child_process"), async (importOriginal) => {
  const original = await importOriginal();
  const execFileSync = ((
    file: string,
    args: readonly string[],
    options: object
  ) => {
    const command = String(
      args.find((arg) => /^[a-z]+(?:-[a-z]+)*$/u.test(arg))
    );

    git.commands.push(command);

    if (
      command === git.failing?.command &&
      git.commands.includes(git.failing.after ?? command)
    ) {
      git.failing = undefined;

      throw new Error(`${command} failed`);
    }

    return original.execFileSync(file, args, options);
  }) as typeof original.execFileSync;

  return { ...original, execFileSync };
});

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The commands only `readSignOffDiff` runs, for a record read alone. */
const ALONE_COMMANDS = ["ls-tree", "show"];

beforeEach(() => {
  git.failing = undefined;
});

/** Generate a record again, with a new body. */
function edit(name: string): void {
  const text = repo.read(toPath(name));

  repo.write(
    toPath(name),
    text
      .replace(
        /generated: .*/u,
        "generated: { by: a/1, at: 2026-10-05T10:00:00Z }"
      )
      .replace("Body text.", "New body text.")
  );
}

/** Whether any record was read alone since the commands were cleared. */
function isAnyReadAlone(): boolean {
  return git.commands.some((command) => ALONE_COMMANDS.includes(command));
}

/** Move a record with `git mv`. */
function move(params: {
  /** Its name. @example "a" */
  from: string;

  /** Its new name. @example "b" */
  to: string;
}): void {
  repo.git("mv", toPath(params.from), toPath(params.to));
}

/** Read each record alone, as `okf diff` does. */
function readAlone(
  names: readonly string[]
): Map<string, Outcome<SignOffDiff>> {
  return new Map(
    toRecords(names).map((record) => [
      record.filePath,
      readSignOffDiff({ ...record, repoRoot: repo.root }),
    ])
  );
}

/** Read the records together, with the commands it takes in `git`. */
function readTogether(
  names: readonly string[]
): Map<string, Outcome<SignOffDiff>> {
  const head = repo.git("rev-parse", "HEAD").trim();
  const records = toRecords(names);

  git.commands = [];

  return readSignOffDiffs({ head, records, repoRoot: repo.root });
}

/** Remove a committed file's blob from the repo. */
function removeBlob(name: string): void {
  const blob = repo.git("rev-parse", name).trim();

  rmSync(path.join(repo.root, ".git/objects", blob.slice(0, 2), blob.slice(2)));
}

/** Commit records already signed off. */
function sign(...names: readonly string[]): void {
  for (const name of names) {
    repo.write(
      toPath(name),
      dashboardRecord({ by: [VERIFIED_BY], title: name })
    );
  }

  repo.commitAll("sign off");
}

/** A record's path from its name. */
function toPath(name: string): string {
  return `kb/${name}.md`;
}

/** The records as they are on disk. */
function toRecords(names: readonly string[]): SignedRecord[] {
  return names.map((name) => ({
    filePath: toPath(name),
    text: repo.read(toPath(name)),
    verifiedBy: VERIFIED_BY,
  }));
}

describe("readSignOffDiffs", () => {
  test("gives each record the diff it has alone, reading none alone", () => {
    // Given - records edited in place, moved, moved with an edit, moved
    // twice, deleted and added back, and signed off again since
    const names = ["é space", "b", "moved", "odd", "twice", "back", "Z"];

    sign("é space", "b", "c", "d", "e", "back", "Z");
    move({ from: "c", to: "moved" });
    move({ from: "e", to: "f" });
    repo.commitAll("move");
    move({ from: "d", to: "odd" });
    edit("odd");
    repo.commitAll("move and edit");
    move({ from: "f", to: "twice" });
    repo.commitAll("move again");

    const back = repo.read(toPath("back"));

    repo.git("rm", "--quiet", toPath("back"));
    repo.commitAll("delete");
    repo.write(toPath("back"), back);
    repo.commitAll("add back");

    for (const name of names) {
      edit(name);
    }

    repo.commitAll("edit");

    // When - reading them together
    const together = readTogether(names);

    // Then - none was read alone
    expect(isAnyReadAlone()).toBe(false);

    // And - each diff is the one it has alone, a moved one's old path named
    expect(together).toStrictEqual(readAlone(names));

    expect(together.get(toPath("twice"))).toStrictEqual({
      isOk: true,
      value: {
        kind: "diff",
        movedFrom: "kb/e.md",
        shortHash: expect.any(String) as unknown,
        text: expect.stringMatching(
          /^diff --git a\/kb\/e\.md b\/kb\/twice\.md\nindex /u
        ) as unknown,
      },
    });

    expect(together.get(toPath("twice"))).toMatchObject({
      value: {
        text: expect.stringContaining(
          "\n--- a/kb/e.md\n+++ b/kb/twice.md\n@@"
        ) as unknown,
      },
    });
  });

  test("starts as many git processes for twelve records as for four", () => {
    // Given - six records, and six that moved
    const kept = ["a0", "a1", "a2", "a3", "a4", "a5"];
    const moved = ["b0", "b1", "b2", "b3", "b4", "b5"];

    sign(...kept, ...moved.map((name) => `old-${name}`));

    for (const name of moved) {
      move({ from: `old-${name}`, to: name });
    }

    repo.commitAll("move");

    // And - each one edited in a commit of its own
    for (const name of [...kept, ...moved]) {
      edit(name);
      repo.commitAll(`edit ${name}`);
    }

    // When - reading two of each, then all twelve
    readTogether([...kept.slice(0, 2), ...moved.slice(0, 2)]);

    const forFour = [...git.commands];

    readTogether([...kept, ...moved]);

    // Then - the same commands, in the same order
    expect(git.commands).toStrictEqual(forFour);
    expect(isAnyReadAlone()).toBe(false);
  });

  test("adds one git log a record in a history with a merge", () => {
    // Given - records signed off on a branch, merged, then edited
    const names = ["a", "b", "c"];

    repo.git("switch", "--quiet", "--create", "side");
    sign(...names);
    repo.git("switch", "--quiet", "main");
    repo.write("other.txt", "other\n");
    repo.commitAll("beside");
    repo.git("merge", "--quiet", "--no-ff", "-m", "merge", "side");

    for (const name of names) {
      edit(name);
    }

    repo.commitAll("edit");

    // When - reading two, then all three
    readTogether(names.slice(0, 2));

    const forTwo = git.commands.length;
    const together = readTogether(names);

    // Then - one more command, and the diffs each has alone
    expect(git.commands.length).toBe(forTwo + 1);
    expect(isAnyReadAlone()).toBe(false);
    expect(together).toStrictEqual(readAlone(names));
  });

  test("gives the whole record when no commit shows what was signed", () => {
    // Given - two records committed already changed since their sign-offs
    for (const name of ["a", "b"]) {
      repo.write(
        toPath(name),
        dashboardRecord({
          by: [VERIFIED_BY],
          generatedAt: "2026-10-05T10:00:00Z",
          title: name,
        })
      );
    }

    repo.commitAll("add");

    // When - reading them together
    const together = readTogether(["a", "b"]);

    // Then - no commit, with nothing diffed
    expect(together).toStrictEqual(readAlone(["a", "b"]));

    expect(together.get(toPath("a"))).toMatchObject({
      value: { kind: "noCommit" },
    });
  });

  test("takes a sign-off in the first commit of all", () => {
    // Given - a history whose first commit holds signed records
    sign("a", "b");
    repo.git("checkout", "--quiet", "--orphan", "fresh");
    repo.commitAll("start");
    edit("a");
    edit("b");
    repo.commitAll("edit");

    // When/Then - the diffs each has alone, none read alone
    const together = readTogether(["a", "b"]);

    expect(isAnyReadAlone()).toBe(false);
    expect(together).toStrictEqual(readAlone(["a", "b"]));
  });

  test("reads alone a record git may name another way, or nobody signed", () => {
    // Given - a record moved to a quoted name, one whose name has a line
    // break, one signed by someone else, and two like any other
    const names = ['q"uote', "line\nbreak", "ann", "a", "b"];

    sign("q", "line\nbreak", "a", "b");
    move({ from: "q", to: 'q"uote' });
    repo.write(toPath("ann"), dashboardRecord({ by: [SECOND_SIGNER] }));
    repo.commitAll("move and add");

    for (const name of names) {
      edit(name);
    }

    repo.commitAll("edit");

    // When - reading them together
    const together = readTogether(names);

    // Then - the diffs each has alone
    expect(isAnyReadAlone()).toBe(true);
    expect(together).toStrictEqual(readAlone(names));

    expect(together.get(toPath("ann"))).toMatchObject({
      value: { kind: "unsigned" },
    });
  });

  test.each([
    { description: "the signed version", lost: "HEAD~1:kb/a.md" },
    { description: "the version before it", lost: "HEAD~2:kb/a.md" },
  ])(
    "says why when $description is lost, for that record alone",
    ({ lost }) => {
      // Given - a draft signed off, then edited, with a version's blob gone
      repo.write(toPath("a"), dashboardRecord({ title: "a" }));
      repo.commitAll("draft");
      sign("a", "b", "c");
      edit("a");
      edit("b");
      edit("c");
      repo.commitAll("edit");
      removeBlob(lost);

      // When - reading them together
      const together = readTogether(["a", "b", "c"]);

      // Then - why, as reading it alone says, and the others' diffs
      expect(together.get(toPath("a"))).toStrictEqual({
        isOk: false,
        reason: expect.stringMatching(
          /^Couldn't read kb\/a\.md at [0-9a-f]{40}: /u
        ) as unknown,
      });

      expect(together).toStrictEqual(readAlone(["a", "b", "c"]));
    }
  );

  test("names each record whose history can't be read", () => {
    // Given - edited records, with a commit's tree gone
    sign("a", "b");
    edit("a");
    edit("b");
    repo.commitAll("edit");
    removeBlob("HEAD~1^{tree}");

    // When/Then - each fails as it does alone
    const together = readTogether(["a", "b"]);

    expect(together.get(toPath("b"))).toStrictEqual({
      isOk: false,
      reason: expect.stringContaining(
        "Couldn't read the history of kb/b.md"
      ) as unknown,
    });

    expect(together).toStrictEqual(readAlone(["a", "b"]));
  });

  test.each([
    { command: "log", description: "log" },
    { command: "diff-tree", description: "diff-tree" },
    {
      after: "diff-tree",
      command: "cat-file",
      description: "cat-file for the versions",
    },
    { command: "update-index", description: "update-index" },
  ])("gives the same diffs when git $description fails", (failing) => {
    // Given - edited records, and a command that fails once
    sign("a", "b");
    edit("a");
    edit("b");
    repo.commitAll("edit");
    git.failing = failing;

    // When - reading them together
    const together = readTogether(["a", "b"]);

    // Then - it failed, and the diffs are the ones each has alone
    expect(git.failing).toBeUndefined();
    expect(together).toStrictEqual(readAlone(["a", "b"]));

    expect(together.get(toPath("a"))).toMatchObject({
      value: { kind: "diff" },
    });
  });

  test.each(["diff.noprefix", "diff.mnemonicPrefix"])(
    "keeps the paths as %s has git write them",
    (key) => {
      // Given - edited records, and config that changes a diff's prefixes
      sign("a", "b");
      edit("a");
      edit("b");
      repo.commitAll("edit");
      repo.git("config", key, "true");

      // When/Then - the diffs each has alone
      expect(readTogether(["a", "b"])).toStrictEqual(readAlone(["a", "b"]));
    }
  );

  test.each([
    { committed: 0o644, description: "gained", onDisk: 0o755 },
    { committed: 0o755, description: "lost", onDisk: 0o644 },
  ])(
    "gives a moved record's diff when only its disk copy $description a bit",
    ({ committed, onDisk }) => {
      // Given - a moved and edited record, and a mode git doesn't look at
      repo.write(toPath("a"), "");
      chmodSync(path.join(repo.root, toPath("a")), committed);
      sign("a", "b");
      move({ from: "a", to: "moved" });
      repo.commitAll("move");
      edit("moved");
      edit("b");
      repo.commitAll("edit");
      repo.git("config", "core.fileMode", "false");
      chmodSync(path.join(repo.root, toPath("moved")), onDisk);

      // When/Then - the diffs each has alone
      expect(readTogether(["moved", "b"])).toStrictEqual(
        readAlone(["moved", "b"])
      );
    }
  );

  test("gives a moved record's diff when only a commit changed its mode", () => {
    // Given - a moved and edited record, whose mode changed in git alone
    sign("a", "b");
    move({ from: "a", to: "moved" });
    repo.commitAll("move");
    repo.git("config", "core.fileMode", "false");
    edit("moved");
    edit("b");
    repo.git("update-index", "--chmod=+x", toPath("moved"));
    repo.commitAll("edit");

    // When/Then - the diffs each has alone
    expect(readTogether(["moved", "b"])).toStrictEqual(
      readAlone(["moved", "b"])
    );
  });

  test("reads a moved record that anyone may run with the others", () => {
    // Given - a moved and edited record whose mode says it can be run
    repo.write(toPath("a"), "");
    chmodSync(path.join(repo.root, toPath("a")), 0o755);
    sign("a", "b");
    move({ from: "a", to: "moved" });
    repo.commitAll("move");
    edit("moved");
    edit("b");
    repo.commitAll("edit");

    // When/Then - the diffs each has alone, none read alone
    const together = readTogether(["moved", "b"]);

    expect(isAnyReadAlone()).toBe(false);
    expect(together).toStrictEqual(readAlone(["moved", "b"]));
  });

  test("diffs a moved record that became a link as git does alone", () => {
    // Given - a signed record moved, then replaced by a link to a changed copy
    sign("a", "b");
    move({ from: "a", to: "moved" });
    repo.commitAll("move");

    repo.write(
      "other.md",
      dashboardRecord({
        by: [VERIFIED_BY],
        generatedAt: "2026-10-05T10:00:00Z",
      })
    );

    rmSync(path.join(repo.root, toPath("moved")));
    symlinkSync("../other.md", path.join(repo.root, toPath("moved")));
    edit("b");
    repo.commitAll("link");

    // When/Then - the diffs each has alone
    expect(readTogether(["moved", "b"])).toStrictEqual(
      readAlone(["moved", "b"])
    );
  });

  test("diffs a record that became a link as git does alone", () => {
    // Given - a signed record replaced by a link to a changed copy
    sign("a", "b");

    repo.write(
      "other.md",
      dashboardRecord({
        by: [VERIFIED_BY],
        generatedAt: "2026-10-05T10:00:00Z",
      })
    );

    rmSync(path.join(repo.root, toPath("a")));
    symlinkSync("../other.md", path.join(repo.root, toPath("a")));
    edit("b");
    repo.commitAll("link");

    // When/Then - the diffs each has alone, none read alone
    const together = readTogether(["a", "b"]);

    expect(isAnyReadAlone()).toBe(false);
    expect(together).toStrictEqual(readAlone(["a", "b"]));
  });

  test("gives nothing for no records", () => {
    // Given - a repo with none

    // When/Then - no diff, and no git
    expect(readTogether([])).toStrictEqual(new Map());
    expect(git.commands).toStrictEqual([]);
  });
});
