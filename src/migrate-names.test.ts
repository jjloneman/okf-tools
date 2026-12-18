import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import type { BundleContext } from "./run-context.ts";

import { EXIT_CODES } from "./exit-codes.ts";
import { runMigrateNames } from "./migrate-names.ts";

/** The current test's scratch repo, configured with one bundle. */
const { repo } = useTestRepo(
  JSON.stringify({ okf: { bundles: ["kb"], verifiedBy: "human:ana-lima" } })
);

/** Run the move over the given bundles, keeping what it prints. */
function runOver(bundleDirs: readonly string[]): {
  /** Its exit code. @example 0 */
  code: number;

  /** The lines it wrote to stderr. @example [] */
  errors: string[];
} {
  const errors: string[] = [];
  const context: BundleContext = {
    bundleDirs,
    cwd: repo.root,
    excludeGlobs: [],
    output: {
      data: () => undefined,
      error: (message) => errors.push(message),
      info: () => undefined,
    },
    repoRoot: repo.root,
  };
  const code = runMigrateNames({ context, shouldWrite: true });

  return { code, errors };
}

describe("runMigrateNames", () => {
  test("fails when the config can't be read for an edit", () => {
    // Given - no okf config, though bundles were resolved
    repo.write("package.json", "{}\n");

    // When - running the move
    const { code, errors } = runOver(["kb"]);

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      expect.stringMatching(/^No okf config yet/u),
    ]);
  });

  test("fails when a bundle can't be listed", () => {
    // Given - a bundle that's a file, not a folder
    repo.write("kb", "not a folder\n");

    // When - running the move
    const { code, errors } = runOver(["kb"]);

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      expect.stringMatching(/^kb can't be listed/u),
    ]);
  });
});
