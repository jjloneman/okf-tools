import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { MOVE_FROM } from "#test/records";
import { useTestRepo } from "#test/repo";

import type * as Git from "./git.ts";

import { applyMove } from "./mv-apply.ts";

/**
 * Which git and disk calls fail from now on, as when another process takes
 * git's index, or the disk starts refusing writes, between two steps.
 *
 * - `failingGit` fails every `git` call whose subcommand it names.
 *
 * - `shouldFailRemoval` fails every `rmSync`, and `shouldFailWrite` every
 *   write through a descriptor, after the open has created the file.
 *
 * - `shouldRefill` writes another file where each `renameSync` took one
 *   from, as an editor still open on the record does when it saves.
 */
const { faults } = vi.hoisted(() => ({
  faults: {
    failingGit: new Set<string>(),
    shouldFailRemoval: false,
    shouldFailWrite: false,
    shouldRefill: false,
  },
}));

/*
 * Stands in for a git whose index another process locks between two of the
 * move's steps, which no real test machine shows; every other call runs.
 */
vi.mock(import("./git.ts"), async (importOriginal) => {
  const original = await importOriginal<typeof Git>();

  return {
    ...original,
    runGit: (params: Parameters<typeof original.runGit>[0]): string => {
      const [command = ""] = params.args;

      if (faults.failingGit.has(command)) {
        throw new Error(`index.lock: File exists, git ${command}`);
      }

      return original.runGit(params);
    },
  };
});

/*
 * Stands in for a disk that stops letting a file be written or removed after
 * it was created, or that another program writes to between two steps; every
 * other call goes to disk for real.
 */
vi.mock(import("node:fs"), async (importOriginal) => {
  const original = await importOriginal();

  return {
    ...original,
    renameSync: (...args: Parameters<typeof original.renameSync>) => {
      original.renameSync(...args);

      if (faults.shouldRefill) {
        original.writeFileSync(args[0], "Saved since.\n");
      }
    },
    rmSync: (...args: Parameters<typeof original.rmSync>) => {
      if (faults.shouldFailRemoval) {
        throw new Error("EPERM: operation not permitted");
      }

      original.rmSync(...args);
    },
    writeFileSync: (...args: Parameters<typeof original.writeFileSync>) => {
      if (faults.shouldFailWrite && typeof args[0] === "number") {
        throw new Error("ENOSPC: no space left on device");
      }

      original.writeFileSync(...args);
    },
  };
});

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** Where each test moves the record: a folder of its own. */
const MOVE_TO = "docs/moved/a.md";

/** The moved record's text. */
const RECORD = "---\ntype: Decision\n---\n\n# A\n";

/** The stub's text, whose content no step reads. */
const STUB = "---\ntype: Decision\nstatus: deprecated\n---\n";

/** An edit that can't be written, since a folder is at its path. */
const FAILING_EDIT = {
  filePath: "docs/moved",
  originalText: "",
  text: "",
} as const;

beforeEach(() => {
  repo.write(MOVE_FROM, RECORD);
  mkdirSync(path.join(repo.root, "docs/moved"));
});

afterEach(() => {
  faults.failingGit.clear();
  faults.shouldFailRemoval = false;
  faults.shouldFailWrite = false;
  faults.shouldRefill = false;
});

/** Move the record and leave a stub, with an edit that fails if asked. */
function apply(params: {
  /** Whether a file after the stub can't be written. @example true */
  shouldFailEdit?: boolean;
}): string | undefined {
  const { shouldFailEdit = false } = params;
  const applied = applyMove({
    edits: shouldFailEdit ? [FAILING_EDIT] : [],
    from: MOVE_FROM,
    repoRoot: repo.root,
    stubText: STUB,
    to: MOVE_TO,
  });

  return applied.isOk ? undefined : applied.reason;
}

/** Read a file, or `undefined` when nothing is at its path. */
function readIfThere(filePath: string): string | undefined {
  return existsSync(path.join(repo.root, filePath))
    ? repo.read(filePath)
    : undefined;
}

describe("applyMove with a stub", () => {
  test.each([
    { description: "a committed record", isCommitted: true },
    { description: "a record staged but never committed", isCommitted: false },
  ])(
    "puts $description and git's index back when a write fails",
    ({ isCommitted }) => {
      // Given - the record as git holds it, with an unstaged edit on top
      repo.git("add", MOVE_FROM);

      if (isCommitted) {
        repo.commitAll("add the record");
      }

      const edited = `${RECORD}\nAn unstaged edit.\n`;
      repo.write(MOVE_FROM, edited);
      const before = {
        index: repo.git("ls-files", "--stage"),
        status: repo.git("status", "--porcelain"),
      };

      // When - a file after the stub can't be written
      const reason = apply({ shouldFailEdit: true });

      // Then - the stub gone, the record and git's index as they were
      expect(reason).toContain("Couldn't write docs/moved: ");

      expect(reason?.split("\n").at(-1)).toBe(
        "The record is back at docs/decisions/a.md."
      );

      expect(readIfThere(MOVE_FROM)).toBe(edited);
      expect(readIfThere(MOVE_TO)).toBeUndefined();

      expect({
        index: repo.git("ls-files", "--stage"),
        status: repo.git("status", "--porcelain"),
      }).toStrictEqual(before);
    }
  );

  test("puts an untracked record back when a write fails", () => {
    // When - a file after the stub can't be written
    const reason = apply({ shouldFailEdit: true });

    // Then - the record over where the stub was
    expect(reason).toContain("\nThe record is back at docs/decisions/a.md.");
    expect(readIfThere(MOVE_FROM)).toBe(RECORD);
    expect(readIfThere(MOVE_TO)).toBeUndefined();
  });

  test("keeps a file that appeared at an untracked record's old path", () => {
    // Given - another program that saves there once the record has moved
    faults.shouldRefill = true;

    // When - moving the record
    const reason = apply({});

    // Then - that file kept, and the record where it moved to
    expect(reason).toMatch(/^Couldn't write docs\/decisions\/a\.md: EEXIST: /u);

    expect(reason?.split("\n").at(-1)).toBe(
      "Couldn't move docs/moved/a.md to docs/decisions/a.md: a file is there already; it's left at docs/moved/a.md."
    );

    expect(readIfThere(MOVE_FROM)).toBe("Saved since.\n");
    expect(readIfThere(MOVE_TO)).toBe(RECORD);
  });

  test("moves the record back when the stub can't be created", () => {
    // Given - a disk with no room for a new file
    repo.commitAll("add the record");
    faults.shouldFailWrite = true;

    // When - moving the record
    const reason = apply({});

    // Then - why, and the record back
    expect(reason).toBe(
      "Couldn't write docs/decisions/a.md: ENOSPC: no space left on device\nNo files changed.\nThe record is back at docs/decisions/a.md."
    );

    expect(readIfThere(MOVE_FROM)).toBe(RECORD);
    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("moves the record back when the stub can't be staged", () => {
    // Given - git's index locked just as the stub is staged
    repo.commitAll("add the record");
    faults.failingGit.add("add");

    // When - moving the record
    const reason = apply({});

    // Then - why, and the record back
    expect(reason).toBe(
      "Couldn't stage the stub at docs/decisions/a.md: index.lock: File exists, git add\nThe record is back at docs/decisions/a.md."
    );

    expect(readIfThere(MOVE_FROM)).toBe(RECORD);
    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("names a stub left behind when it can't be staged or removed", () => {
    // Given - git's index locked, and a disk that refuses removals
    repo.commitAll("add the record");
    faults.failingGit.add("add");
    faults.shouldFailRemoval = true;

    // When - moving the record
    const reason = apply({});

    // Then - the stub at the old path, and the record at the new one
    expect(reason?.split("\n").slice(0, 2)).toStrictEqual([
      "Couldn't stage the stub at docs/decisions/a.md: index.lock: File exists, git add",
      "It's left behind, since removing it failed: EPERM: operation not permitted",
    ]);

    expect(reason).toContain(
      "\nCouldn't move docs/moved/a.md to docs/decisions/a.md: "
    );

    expect(reason).toMatch(/; it's left at docs\/moved\/a\.md\.$/u);

    expect(readIfThere(MOVE_FROM)).toBe(STUB);
    expect(readIfThere(MOVE_TO)).toBe(RECORD);
  });

  test.each([
    {
      description: "git can't unstage it",
      fail: (): void => {
        faults.failingGit.add("rm");
      },
      why: "index.lock: File exists, git rm",
    },
    {
      description: "the disk refuses to remove it",
      fail: (): void => {
        faults.shouldFailRemoval = true;
      },
      why: "EPERM: operation not permitted",
    },
  ])("names both files left when $description", ({ fail, why }) => {
    // Given - a stub that can't be taken back out
    repo.commitAll("add the record");
    fail();

    // When - a file after the stub can't be written
    const reason = apply({ shouldFailEdit: true });

    // Then - the stub and the record each where it's left
    expect(reason).toContain(
      `\nCouldn't remove the stub at docs/decisions/a.md: ${why}; it's left there, and the record at docs/moved/a.md.`
    );

    expect(readIfThere(MOVE_FROM)).toBe(STUB);
    expect(readIfThere(MOVE_TO)).toBe(RECORD);
  });
});
