import { rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { unwrap, useTestRepo } from "#test/repo";

import type { InitOptions } from "./options/init.ts";

import { planConfig } from "./init-config.ts";
import { createOutput } from "./output.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo('{ "okf": { "bundles": ["kb"] } }\n');

/** `okf init`'s flags with nothing passed. */
const OPTIONS: InitOptions = {
  bundles: [],
  by: undefined,
  gitConfig: "skip",
  isCheck: false,
  shouldWriteClaudeHook: false,
  shouldWriteCopilot: false,
  shouldWriteWorkflows: false,
  signOffEnvironment: undefined,
};

describe("planConfig", () => {
  test("keeps a config that needs no change", () => {
    // Given - a bundle folder the config names
    repo.write("kb/index.md", "# KB\n");

    // When - planning with no flags
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: OPTIONS,
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    );

    // Then - the bundle, and nothing to write
    expect(planned).toStrictEqual({ bundleDirs: ["kb"], text: undefined });
  });

  test("writes the bundles and the signer the flags give", () => {
    // Given - a second bundle folder
    repo.write("kb/index.md", "# KB\n");
    repo.write("refs/index.md", "# Refs\n");

    // When - planning with --bundle and --by
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: { ...OPTIONS, bundles: ["refs"], by: "human:someone" },
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    );

    // Then - both in the new text
    expect(planned.bundleDirs).toStrictEqual(["refs"]);

    expect(JSON.parse(planned.text ?? "{}")).toMatchObject({
      okf: { bundles: ["refs"], verifiedBy: "human:someone" },
    });
  });

  test("writes the signer composed, however --by types its accent", () => {
    // Given - a bundle folder
    repo.write("kb/index.md", "# KB\n");

    // When - planning with a --by whose accent is decomposed
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: {
          ...OPTIONS,
          by: `human:Jose${String.fromCodePoint(0x3_01)}`,
        },
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    );

    // Then - one character for the accent
    expect(JSON.parse(planned.text ?? "{}")).toMatchObject({
      okf: { verifiedBy: "human:Jos\u00e9" },
    });
  });

  test("refuses a repo with no package.json", () => {
    // Given - no package.json
    rmSync(path.join(repo.root, "package.json"));

    // When/Then - why
    expect(
      planConfig({
        cwd: repo.root,
        options: OPTIONS,
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    ).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(/^No package\.json at /u) as unknown,
    });
  });
});
