import { afterEach, describe, expect, test, vi } from "vitest";

import { record, useTestRepo } from "#test/repo";

import { runCheck } from "./check.ts";
import { EXIT_CODES } from "./exit-codes.ts";

/** Which git call the current test fails, by a word in its arguments. */
const FAILING = vi.hoisted(() => ({ word: "" }));

// Stands in for git FAILING partway through the import-only check, which no
// real test machine shows; every other call runs git for real.
vi.mock(import("node:child_process"), async (importOriginal) => {
  const original = await importOriginal();

  return {
    ...original,
    execFileSync: ((...args: Parameters<typeof original.execFileSync>) => {
      const input = args[2]?.input;
      const words = [
        ...(args[1] ?? []),
        typeof input === "string" ? input : "",
      ];

      if (
        FAILING.word !== "" &&
        words.some((word) => word.includes(FAILING.word))
      ) {
        throw new Error("git failed");
      }

      return original.execFileSync(...args);
    }) as typeof original.execFileSync,
  };
});

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

afterEach(() => {
  FAILING.word = "";
});

/**
 * Check the scratch repo's `kb` bundle, as `okf check` does.
 *
 * @returns the exit code, and what it printed to stderr and stdout.
 */
function check(): {
  /** The exit code. @example 0 */
  code: number;

  /** What it printed to stderr. @example `[]` */
  errors: string[];

  /** What it printed to stdout. @example `["2 files checked: …"]` */
  infos: string[];
} {
  const errors: string[] = [];
  const infos: string[] = [];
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
    isDryRun: false,
    isFix: false,
    isGitHubActions: false,
    isStrict: false,
    reviewFile: undefined,
  });

  return { code, errors, infos };
}

/** A record generated in 2026 that cites `src/a.ts`. */
const CITING = record([
  "type: Decision",
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
  "sources: [{ resource: ../src/a.ts }]",
]);

describe("runCheck when git can't read what the import-only check needs", () => {
  test("says so when it can't read a moved name's module, and keeps the warning", () => {
    // Given - a record, then its cited module's helper moved to a new module
    const module = 'import { helper } from "./helper.ts";\nhelper();\n';

    repo.write("kb/index.md", '---\nokf_version: "0.3"\n---\n# KB\n');
    repo.write("src/a.ts", module);
    repo.write("src/helper.ts", "export const helper = () => 1;\n");
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/a.ts", module.replace("./", "./lib/"));
    repo.write("src/lib/helper.ts", "export const helper = () => 1;\n");
    repo.commitAll("move the helper");
    FAILING.word = "src/lib/helper.ts";

    // When - checking it
    const { code, errors, infos } = check();

    // Then - the failure on stderr, and the source's warning kept
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([
      "Couldn't tell which sources of kb/a.md changed only in their imports: git failed; T007 warns about them as before.",
    ]);
    expect(infos).toStrictEqual([
      expect.stringContaining("T007"),
      "2 files checked: 0 errors, 1 warning, 0 info.",
    ]);
  });

  test("says so when it can't list a module's commits past a merge", () => {
    // Given - a record, then a branch that moved its cited module's import,
    // merged
    repo.write("kb/index.md", '---\nokf_version: "0.3"\n---\n# KB\n');
    repo.write("src/a.ts", 'import { b } from "./b.ts";\nb();\n');
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    repo.write("src/a.ts", 'import { b } from "./lib/b.ts";\nb();\n');
    repo.commitAll("move b");
    repo.git("switch", "--quiet", "main");
    repo.write("c.md", "c\n");
    repo.commitAll("add c");
    repo.git("merge", "--quiet", "--no-edit", "side");
    FAILING.word = "--full-history";

    // When - checking it
    const { code, errors, infos } = check();

    // Then - the failure on stderr, and the source's warning kept
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([
      "Couldn't tell which sources of kb/a.md changed only in their imports: git failed; T007 warns about them as before.",
    ]);
    expect(infos).toStrictEqual([
      expect.stringContaining("T007"),
      "2 files checked: 0 errors, 1 warning, 0 info.",
    ]);
  });
});
