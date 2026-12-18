import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { EMPTY_PACKAGE_JSON, readGitConfig } from "#test/repo";

import { EXIT_CODES } from "./exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

/** The reason a config in both files gives. */
const BOTH =
  "Both okf.config.json and the `okf` key of package.json hold okf settings; keep one.";

beforeEach(() => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
});

/** Run `okf init` from the repo root with these flags. */
function runInit(args: readonly string[]): Promise<number> {
  return runOkf({ args: ["init", ...args], cwd: repo.root });
}

describe("okf init with okf.config.json", () => {
  test("keeps the config in okf.config.json in a repo with no package.json", async () => {
    // Given - no package.json
    rmSync(path.join(repo.root, "package.json"));

    // When - initializing
    const code = await runInit([
      "--bundle",
      "docs/decisions",
      "--by",
      "human:jj",
    ]);

    // Then - the config in a new okf.config.json, and no package.json
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toContain("[okf] Created okf.config.json.");

    expect(JSON.parse(repo.read("okf.config.json"))).toMatchObject({
      bundles: ["docs/decisions"],
      verifiedBy: "human:jj",
    });

    expect(existsSync(path.join(repo.root, "package.json"))).toBe(false);
  });

  test("edits an okf.config.json with comments, keeping them", async () => {
    // Given - a commented okf.config.json beside a package.json with no okf
    const text = [
      "// okf-tools' settings.",
      "{",
      '  "bundles": ["docs/decisions"], // the decisions',
      "}",
      "",
    ].join("\n");

    repo.write("okf.config.json", text);

    // When - setting a signer
    const code = await runInit(["--by", "human:jj"]);

    // Then - the signer added, every comment kept, package.json untouched
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toContain("[okf] Updated okf.config.json.");

    expect(repo.read("okf.config.json")).toBe(
      [
        "// okf-tools' settings.",
        "{",
        '  "bundles": ["docs/decisions"], // the decisions',
        '  "verifiedBy": "human:jj",',
        "}",
        "",
      ].join("\n")
    );

    expect(repo.read("package.json")).toBe(EMPTY_PACKAGE_JSON);
  });

  test.each([
    { args: [], description: "refreshing" },
    { args: ["--check", "--no-git-config"], description: "checking" },
  ])("refuses a config in both files when $description", async ({ args }) => {
    // Given - settings in both
    repo.write("okf.config.json", '{ "bundles": ["docs/decisions"] }\n');
    repo.write("package.json", '{ "okf": {} }\n');

    // When - running it
    const code = await runInit(args);

    // Then - why, and nothing written
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors).toStrictEqual([`[okf] ${BOTH}`]);
    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
  });

  test("lists a config in both files as the problem, and passes", async () => {
    // Given - settings in both
    repo.write("okf.config.json", "{}\n");
    repo.write("package.json", '{ "okf": {} }\n');

    // When - listing as JSON
    const code = await runInit(["--list", "--format", "json"]);

    // Then - the reason, as the report's problem
    expect(code).toBe(EXIT_CODES.ok);

    expect(JSON.parse(infos.join("\n"))).toMatchObject({ problem: BOTH });
  });

  test("passes an install on an okf.config.json it can't read", async () => {
    // Given - a folder where the file goes
    mkdirSync(path.join(repo.root, "okf.config.json"));

    // When - running it as an install does
    const code = await runInit(["--git-config-only"]);

    // Then - why, but a pass, with nothing set
    expect(code).toBe(EXIT_CODES.ok);

    expect(errors).toStrictEqual([
      expect.stringMatching(/^\[okf\] okf\.config\.json isn't a file\./u),
    ]);

    expect(readGitConfig({ key: "merge.okf.name", repo })).toBeUndefined();
  });
});
