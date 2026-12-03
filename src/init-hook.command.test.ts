import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  buildHookCommand,
  findMissingInstall,
  HOOK_MARKER,
} from "./init-hook.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo('{ "okf": { "bundles": ["docs/decisions"] } }\n');

/** An `okf` entry outside the repo, so the hook runs the package's bin. */
const PACKAGE_ENTRY = "/elsewhere/node_modules/okf/dist/okf-bin.js";

/** The command `okf init` writes for the package's bin. */
const COMMAND = `if [ -x "$CLAUDE_PROJECT_DIR"/node_modules/.bin/okf ]; then "$CLAUDE_PROJECT_DIR"/node_modules/.bin/okf hook; fi ${HOOK_MARKER}`;

/** Run a hook command through `sh -c`, as Claude Code does, in a project. */
function runCommand(params: {
  /** The command to run. @example "okf hook" */
  command: string;

  /** The project's root, as `CLAUDE_PROJECT_DIR`. @example "/repo" */
  projectDir: string;
}): string {
  const { command, projectDir } = params;

  return execFileSync("sh", ["-c", command], {
    cwd: tmpdir(),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
  });
}

describe("buildHookCommand", () => {
  test("runs the package's bin from the project, only once installed", () => {
    // Given - a project with a stand-in bin that prints its arguments, and
    // one with none, each in a folder with a space
    const folder = mkdtempSync(path.join(tmpdir(), "okf hook "));
    const installed = path.join(folder, "installed");
    const bin = path.join(installed, "node_modules/.bin/okf");

    mkdirSync(path.dirname(bin), { recursive: true });
    writeFileSync(bin, '#!/bin/sh\necho "ran $*"\n');
    chmodSync(bin, 0o755);

    try {
      // When - building the command, then running it in each
      const command = buildHookCommand({
        binPath: PACKAGE_ENTRY,
        repoRoot: repo.root,
      });

      // Then - the bin runs where it's installed, and nothing runs elsewhere
      expect(command).toBe(COMMAND);
      expect(runCommand({ command, projectDir: installed })).toBe("ran hook\n");
      expect(
        runCommand({ command, projectDir: path.join(folder, "bare") })
      ).toBe("");
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  test.each([
    {
      description: "a plain path",
      entry: "src/okf-bin.ts",
      expected: `if [ -d "$CLAUDE_PROJECT_DIR"/node_modules ]; then node "$CLAUDE_PROJECT_DIR"/src/okf-bin.ts hook; fi ${HOOK_MARKER}`,
    },
    {
      description: "a path the shell would split",
      entry: "my src/okf-bin.ts",
      expected: `if [ -d "$CLAUDE_PROJECT_DIR"/node_modules ]; then node "$CLAUDE_PROJECT_DIR"/'my src/okf-bin.ts' hook; fi ${HOOK_MARKER}`,
    },
  ])(
    "runs the repo's own source through node, from $description",
    ({ entry, expected }) => {
      // Given - the running entry is a file in the repo
      repo.write(entry, "");

      // When/Then - node runs it from the project's root
      expect(
        buildHookCommand({
          binPath: path.join(repo.root, entry),
          repoRoot: repo.root,
        })
      ).toBe(expected);
    }
  );

  test("runs nothing from the source before the install", () => {
    // Given - the repo's own source, with no node_modules beside it
    repo.write("src/okf-bin.ts", "");

    const command = buildHookCommand({
      binPath: path.join(repo.root, "src/okf-bin.ts"),
      repoRoot: repo.root,
    });

    // When/Then - the command prints nothing and succeeds
    expect(runCommand({ command, projectDir: repo.root })).toBe("");
  });
});

describe("findMissingInstall", () => {
  test.each([
    {
      description: "the package's bin, not installed",
      entry: PACKAGE_ENTRY,
      expected: /add @jjloneman\/okf-tools as a dev dependency\.$/u,
      installed: undefined,
    },
    {
      description: "the package's bin, installed",
      entry: PACKAGE_ENTRY,
      expected: undefined,
      installed: "node_modules/.bin/okf",
    },
    {
      description: "the repo's own source, before its install",
      entry: "src/okf-bin.ts",
      expected: /run your package manager's install\.$/u,
      installed: undefined,
    },
    {
      description: "the repo's own source, installed",
      entry: "src/okf-bin.ts",
      expected: undefined,
      installed: "node_modules/.modules.yaml",
    },
  ])("says what to do for $description", ({ entry, expected, installed }) => {
    // Given - the running entry, and what's installed
    if (installed !== undefined) {
      repo.write(installed, "");
    }

    if (!path.isAbsolute(entry)) {
      repo.write(entry, "");
    }

    // When - looking for a missing install
    const missing = findMissingInstall({
      binPath: path.isAbsolute(entry) ? entry : path.join(repo.root, entry),
      repoRoot: repo.root,
    });

    // Then - what to do, or nothing
    if (expected === undefined) {
      expect(missing).toBeUndefined();
    } else {
      expect(missing).toMatch(expected);
    }
  });
});
