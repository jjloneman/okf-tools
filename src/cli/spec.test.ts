import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";

import { useConsole } from "#test/cli";
import { useTestRepo } from "#test/repo";

import { run } from "../cli.ts";
import { EXIT_CODES } from "../exit-codes.ts";
import { SPEC_USAGE } from "../options/spec.ts";
import { createOutput } from "../output.ts";
import { SPEC_URL } from "../spec.ts";
import { runSpecCommand } from "./spec.ts";

/** A directory that doesn't exist, since the command reads only the spec. */
const NOWHERE = "/nonexistent/okf-spec";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The lines each run prints. */
const { errors, infos } = useConsole();

/** Run `okf spec` with the given arguments. */
function runSpec(args: readonly string[]): Promise<number> {
  return run({
    args: ["spec", ...args],
    cwd: NOWHERE,
    isInteractive: false,
    program: "okf",
  });
}

describe("okf spec", () => {
  test("prints the whole spec as the file holds it, with no prefix", async () => {
    // When - asking for the spec
    const code = await runSpec([]);

    // Then - the file's text, whose last line break console.log adds back
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos.map((line) => `${line}\n`)).toStrictEqual([
      readFileSync(SPEC_URL, "utf8"),
    ]);

    expect(errors).toStrictEqual([]);
  });

  test("prints one section", async () => {
    // When - asking for the actor convention, as the spec cites it
    const code = await runSpec(["--section", "§7"]);

    // Then - section 7 alone, up to section 8
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toHaveLength(1);
    expect(infos[0]).toMatch(/^## 7\. Actor convention\n/u);
    expect(infos[0]).not.toContain("## 8.");
    expect(infos[0]).not.toMatch(/\n---$/u);
  });

  test("fails, naming the sections, for one the spec doesn't have", async () => {
    // When - asking for a section past the last
    const code = await runSpec(["--section", "99"]);

    // Then - why, prefixed, and nothing on stdout
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([]);

    expect(errors.join("\n")).toMatch(
      /^\[okf\] The spec has no section 99; its sections are 1, 2, /u
    );
  });

  test("prints where the spec is for --path", async () => {
    // When - asking for the path
    const code = await runSpec(["--path"]);

    // Then - the installed copy's absolute path
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toStrictEqual([fileURLToPath(SPEC_URL)]);
  });

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runSpec(["--help"]);

    // Then - the usage, prefixed like any other line
    expect(code).toBe(EXIT_CODES.ok);

    expect(infos.join("\n")).toBe(
      SPEC_USAGE.replaceAll(/^/gmu, "[okf] ").replaceAll(/ $/gmu, "")
    );
  });

  test("fails with its usage when given a path", async () => {
    // When - passing a path it doesn't take
    const code = await runSpec(["SPEC.md"]);

    // Then - why, then the usage, on stderr
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors.join("\n")).toContain(
      "[okf] okf spec takes no paths, but was given SPEC.md."
    );

    expect(errors.join("\n")).toContain("[okf] usage: okf spec");
  });
});

describe("runSpecCommand", () => {
  test.each([
    { args: [], description: "the spec" },
    { args: ["--section", "7"], description: "a section" },
  ])("fails when the file is missing, asked for $description", ({ args }) => {
    // Given - a copy that isn't there, as in a broken install
    const missing = path.join(repo.root, "spec/SPEC.md");

    // When - running the command against it
    const code = runSpecCommand({
      args,
      output: createOutput("okf"),
      specUrl: pathToFileURL(missing),
    });

    // Then - where it looked, and nothing printed as the spec
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([]);

    expect(errors.join("\n")).toContain(
      `[okf] Couldn't read the spec at ${missing}: `
    );
  });

  test("fails --path when the file is missing", () => {
    // Given - a copy that isn't there
    const missing = path.join(repo.root, "spec/SPEC.md");

    // When - asking where it is
    const code = runSpecCommand({
      args: ["--path"],
      output: createOutput("okf"),
      specUrl: pathToFileURL(missing),
    });

    // Then - no path printed, and what to do
    expect(code).toBe(EXIT_CODES.failure);
    expect(infos).toStrictEqual([]);

    expect(errors).toStrictEqual([
      `[okf] The spec isn't at ${missing}; reinstall okf-tools.`,
    ]);
  });
});
