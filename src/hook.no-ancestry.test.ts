import path from "node:path";
import { describe, expect, test, vi } from "vitest";

import { ROOT_INDEX } from "#test/records";
import { record, useTestRepo } from "#test/repo";

import { runHook } from "./hook.ts";
import { createOutput } from "./output.ts";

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
const { repo } = useTestRepo('{ "okf": { "bundles": ["kb"] } }\n');

describe("runHook when git can't place a source's commits", () => {
  test("tells the agent, apart from the problems to fix", () => {
    // Given - a record, then its source changed on a branch merged back
    // with a merge commit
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

    // When - the hook runs after the record's write
    const answer = runHook({
      input: JSON.stringify({
        tool_input: { file_path: path.join(repo.root, "kb/a.md") },
      }),
      output: createOutput("okf"),
      projectDir: repo.root,
    });

    // Then - the failure, as a note the agent needn't fix
    expect(answer.isOk).toBe(true);
    expect(
      answer.isOk && answer.value !== undefined
        ? (JSON.parse(answer.value) as unknown)
        : undefined
    ).toStrictEqual({
      hookSpecificOutput: {
        additionalContext:
          "okf check couldn't read everything it checks this file against:\n- Couldn't tell which commits are in the history of kb/a.md: rev-list failed; the source rules skip it.\nTell the person if it matters to your change; you don't need to fix it.\nThis hook reports and never blocks.",
        hookEventName: "PostToolUse",
      },
    });
  });
});
