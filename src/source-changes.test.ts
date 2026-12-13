import { describe, expect, test, vi } from "vitest";

import { ROOT_INDEX } from "#test/records";
import { record, useTestRepo } from "#test/repo";

import { readSourceChangesOrSay } from "./source-changes.ts";

// Stands in for git failing to place a record's commits, which no real
// test machine shows; every other call runs git for real.
vi.mock(import("node:child_process"), async (importOriginal) => {
  const original = await importOriginal();

  return {
    ...original,
    execFileSync: ((...args: Parameters<typeof original.execFileSync>) => {
      if (args[1]?.includes("rev-list") === true) {
        throw new Error("rev-list failed");
      }

      return original.execFileSync(...args);
    }) as typeof original.execFileSync,
  };
});

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("readSourceChangesOrSay when git can't place a source's commits", () => {
  test("says so, and reads the record as unchanged", () => {
    // Given - a record, then its source changed on a branch merged back with
    // a merge commit, so its commits must be placed
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("src/a.ts", "a\n");

    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "sources: [{ resource: ../src/a.ts }]",
      ])
    );

    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");
    repo.git("switch", "--quiet", "main");
    repo.write("c.md", "c\n");
    repo.commitAll("add c");
    repo.git("merge", "--quiet", "--no-ff", "--no-edit", "side");
    const said: string[] = [];

    // When - reading the source changes
    const sources = readSourceChangesOrSay({
      context: {
        bundleDirs: ["kb"],
        cwd: repo.root,
        excludeGlobs: [],
        output: {
          data: () => undefined,
          error: () => undefined,
          info: () => undefined,
        },
        repoRoot: repo.root,
      },
      say: (line) => said.push(line),
    });

    // Then - the failure said, and no change for the record
    expect(said).toStrictEqual([
      "Couldn't tell which commits are in the history of kb/a.md: rev-list failed; the source rules skip it.",
    ]);

    expect(sources.changes.size).toBe(0);
  });
});
