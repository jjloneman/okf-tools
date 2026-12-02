import { describe, expect, test, vi } from "vitest";

import { record, useTestRepo } from "#test/repo";

import { runCheck } from "./check.ts";
import { EXIT_CODES } from "./exit-codes.ts";

// Stands in for git failing to read the module a moved name comes from,
// which no real test machine shows; every other call runs git for real.
vi.mock(import("node:child_process"), async (importOriginal) => {
  const original = await importOriginal();

  return {
    ...original,
    execFileSync: ((...args: Parameters<typeof original.execFileSync>) => {
      const input = args[2]?.input;

      if (typeof input === "string" && input.includes("src/lib/helper.ts")) {
        throw new Error("cat-file failed");
      }

      return original.execFileSync(...args);
    }) as typeof original.execFileSync,
  };
});

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

describe("runCheck when git can't read a moved name's module", () => {
  test("says so, and keeps the warning", () => {
    // Given - a record, then its cited module's helper moved to a new module
    const module = 'import { helper } from "./helper.ts";\nhelper();\n';

    repo.write("kb/index.md", '---\nokf_version: "0.3"\n---\n# KB\n');
    repo.write("src/a.ts", module);
    repo.write("src/helper.ts", "export const helper = () => 1;\n");
    repo.write(
      "kb/a.md",
      record([
        "type: Decision",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
        "sources: [{ resource: ../src/a.ts }]",
      ])
    );
    repo.commitAll("add the record");
    repo.write("src/a.ts", module.replace("./", "./lib/"));
    repo.write("src/lib/helper.ts", "export const helper = () => 1;\n");
    repo.commitAll("move the helper");
    const errors: string[] = [];
    const infos: string[] = [];

    // When - checking it
    const code = runCheck({
      context: {
        bundleDirs: ["kb"],
        cwd: repo.root,
        excludeGlobs: [],
        output: {
          data: () => undefined,
          error: (message) => errors.push(message),
          info: (message) => infos.push(message),
        },
        repoRoot: repo.root,
      },
      drafts: undefined,
      format: "text",
      houseRules: {},
      isChanged: false,
      isFix: false,
      isGitHubActions: false,
      isStrict: false,
      reviewFile: undefined,
    });

    // Then - the failure on stderr, and the source's warning kept
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([
      "Couldn't tell which sources of kb/a.md changed only in their imports: cat-file failed; T007 warns about them as before.",
    ]);
    expect(infos).toStrictEqual([
      expect.stringContaining("T007"),
      "2 files checked: 0 errors, 1 warning, 0 info.",
    ]);
  });
});
