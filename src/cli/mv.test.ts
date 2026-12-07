import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { draftRecord } from "#test/repo";

import { run } from "../cli.ts";
import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

/** A move `okf mv` makes in both bundles' repo. */
const MOVE = ["docs/decisions/a.md", "docs/decisions/c.md"];

/** Run `okf mv` from the repo root. */
function runMv(args: string[]): Promise<number> {
  return run({
    args: ["mv", ...args],
    cwd: repo.root,
    isInteractive: false,
    program: "okf",
  });
}

describe("run as okf mv", () => {
  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runMv(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain(
      "[okf] usage: okf mv <record> <to> --by <producer>"
    );
    expect(errors).toStrictEqual([]);
  });

  test("prints why and its usage for a usage error", async () => {
    // When - passing a verify flag
    const code = await runMv([...MOVE, "--by", "claude-code/2.2.0", "--yes"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(/--yes[\s\S]*usage: okf mv /u);
  });

  test("moves a record in the configured bundles", async () => {
    // Given - a record in a bundle declared v0.3
    repo.write(
      "docs/decisions/index.md",
      '---\nokf_version: "0.3"\n---\n# D\n'
    );
    repo.write("docs/decisions/a.md", draftRecord("A"));
    mkdirSync(path.join(repo.root, "docs/references"));

    // When - moving it
    const code = await runMv([...MOVE, "--by", "claude-code/2.2.0"]);

    // Then - it moved, writing as `okf`
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toStrictEqual([
      "[okf] Moved docs/decisions/a.md to docs/decisions/c.md.",
      "[okf] Rewrote docs/decisions/index.md.",
    ]);
    expect(repo.read("docs/decisions/c.md")).toBe(draftRecord("A"));
  });

  test("fails when no bundles are configured", async () => {
    // Given - a config naming no bundles
    repo.write("package.json", "{}\n");

    // When - running it
    const code = await runMv([...MOVE, "--by", "claude-code/2.2.0"]);

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("package.json");
    expect(infos).toStrictEqual([]);
  });

  test("reports an unexpected error instead of throwing", async () => {
    // Given - a package.json that's a folder, so reading it throws
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - running it
    const code = await runMv([...MOVE, "--by", "claude-code/2.2.0"]);

    // Then - the error, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("EISDIR");
  });
});
