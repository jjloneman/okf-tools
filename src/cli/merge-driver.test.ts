import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";

import { run } from "../cli.ts";
import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

describe("run as okf merge-driver", () => {
  /** Run `okf merge-driver` from the repo root. */
  function runMergeDriver(args: string[]): Promise<number> {
    return run({
      args: ["merge-driver", ...args],
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });
  }

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runMergeDriver(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain(
      "[okf] usage: okf merge-driver [options] <base> <ours> <theirs> <path>"
    );
  });

  test("prints why and its usage for a usage error", async () => {
    // When - naming too few files
    const code = await runMergeDriver(["base"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(
      /Name the base, ours and theirs files[\s\S]*usage: okf merge-driver/u
    );
  });

  test("merges the files it's given over ours, needing no config", async () => {
    // Given - three versions, only one side edited, named in full, since
    // git's paths are from the process's own directory
    repo.write("base", "one\n");
    repo.write("ours", "one\n");
    repo.write("theirs", "two\n");

    // When - merging them
    const code = await runMergeDriver(
      ["base", "ours", "theirs"]
        .map((name) => path.join(repo.root, name))
        .concat("a.md")
    );

    // Then - their edit, written over ours
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read("ours")).toBe("two\n");
  });
});
