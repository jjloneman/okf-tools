import { chmodSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { COMMAND, LINES, PACKAGE_ENTRY } from "#test/init";
import { RUNNING } from "#test/list";
import { EMPTY_PACKAGE_JSON, isRoot } from "#test/repo";
import { fakeStamp } from "#test/workflows";

import type { PartsReport } from "./init-list-types.ts";

import { BLOCK_END, BLOCK_START } from "./agent-block.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { COPILOT_PATH } from "./init-list-files.ts";
import { LISTED_PARTS } from "./init-list-parts.ts";
import {
  buildPartsReport,
  formatPartsReport,
  reportOptionalParts,
} from "./init-list.ts";
import { createOutput } from "./output.ts";
import { skillFilePath } from "./skills.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

/** A block an older version wrote. */
const STALE_BLOCK = `${BLOCK_START}\n- an old rule\n${BLOCK_END}\n`;

/** Claude Code's settings. */
const SETTINGS = ".claude/settings.json";

/** The parts `okf init --check` checks when no flag is passed. */
const CHECKED: ReadonlySet<string> = new Set([
  "agent-block",
  "claude-hook",
  "config-schema",
  "copilot",
  "merge-driver",
  "skills",
]);

/** The parts a repo adds only when it wants them. */
const OPTIONAL: ReadonlySet<string> = new Set(
  LISTED_PARTS.filter(({ isOptional }) => isOptional).map(({ name }) => name)
);

beforeEach(() => {
  repo.write("docs/decisions/index.md", '---\nokf_version: "0.3"\n---\n');
});

/** Build the scratch repo's report, as a fabricated release would. */
function build(): PartsReport {
  return buildPartsReport({
    binPath: PACKAGE_ENTRY,
    readStamp: fakeStamp,
    repoRoot: repo.root,
    running: RUNNING,
  });
}

/** Claude Code's settings with one hook command. */
function renderHook(command: string): string {
  return JSON.stringify({
    hooks: { PostToolUse: [{ hooks: [{ command, type: "command" }] }] },
  });
}

/** Run `okf init` from the repo root. */
function runInit(...args: string[]): Promise<number> {
  return runOkf({ args: ["init", ...args] });
}

/** Every file in the scratch repo and its git config, to compare. */
function snapshot(): string {
  return [
    repo.git("status", "--porcelain", "--untracked-files=all", "--ignored"),
    repo.git("diff", "HEAD"),
    repo.git("config", "--local", "--list"),
  ].join("\n");
}

describe("okf init --list", () => {
  test.each([
    {
      description: "with none of the parts",
      setUp: () => Promise.resolve(),
    },
    {
      description: "with the default parts",
      setUp: async () => {
        await runInit("--bundle", "docs/decisions", "--by", "human:x");
      },
    },
    {
      description: "with a package.json it can't read",
      setUp: () => {
        repo.write("package.json", "{ okf");

        return Promise.resolve();
      },
    },
  ])("writes nothing and exits 0 in a repo $description", async ({ setUp }) => {
    // Given - the repo
    await setUp();
    const before = snapshot();
    errors.length = 0;
    infos.length = 0;

    // When - listing as text, then as JSON
    const codes = [
      await runInit("--list"),
      await runInit("--list", "--format", "json"),
    ];

    // Then - two reports, and the repo as it was
    expect(codes).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(errors).toStrictEqual([]);
    expect(infos).toHaveLength(2);
    expect(snapshot()).toBe(before);
  });

  test("prints JSON a program can read, with no prefix", async () => {
    // When - listing as JSON
    await runInit("--list", "--format", "json");

    // Then - every part, in the table's order
    expect(JSON.parse(String(infos[0]))).toMatchObject({
      parts: LISTED_PARTS.map(({ name, title }) => ({ name, title })),
      problem: null,
      repoVersion: null,
      schemaVersion: 1,
    });
  });

  test("fails outside a git repo", async () => {
    // Given - the folder that holds the scratch repos
    const outside = path.dirname(repo.root);

    // When - listing from above it
    const code = await runOkf({ args: ["init", "--list"], cwd: outside });

    // Then - there's no repo to report on
    expect(code).toBe(EXIT_CODES.failure);
  });
});

describe("buildPartsReport", () => {
  test("marks a part okf.skip leaves out as not applicable", () => {
    // Given - a repo that skips the skills
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["docs/decisions"], "skip": ["skills"] } }'
    );

    // When/Then - its row says why, with no step
    expect(build().parts).toContainEqual({
      detail: "skipped in okf.skip",
      name: "skills",
      next: [],
      state: "not-applicable",
      title: "Skills",
    });
  });

  test("names the problem in a config it can't read, and reads the rest", () => {
    // Given - a version, a bad setting, and an agent block
    repo.write(
      "package.json",
      JSON.stringify({
        devDependencies: { "@jjloneman/okf-tools": RUNNING },
        okf: { bundles: "docs", rules: "strict", skip: "skills" },
      })
    );

    repo.write("AGENTS.md", STALE_BLOCK);

    // When - building the report
    const report = build();

    // Then - the version and the block are read, and what needs the config
    // isn't
    expect(report.problem).toBe(
      "`okf.bundles` in package.json must be a list of directories."
    );

    expect(report.repoVersion).toBe(RUNNING);

    expect(report.parts).toContainEqual({
      detail: "AGENTS.md's okf block is out of date",
      name: "agent-block",
      next: ["npx --no -- okf init"],
      state: "outdated",
      title: "Agent rules",
    });

    expect(report.parts).toContainEqual({
      detail: "not checked, since the okf config can't be read",
      name: "bundles",
      next: [],
      state: "outdated",
      title: "Bundles and signer",
    });
  });

  test.skipIf(isRoot)("reports a file it isn't allowed to read", () => {
    // Given - a locked package.json and AGENTS.md
    repo.write("AGENTS.md", "# Agents\n");

    for (const name of ["AGENTS.md", "package.json"]) {
      chmodSync(path.join(repo.root, name), 0o000);
    }

    // When - building the report
    const report = build();

    // Then - both are problems, not a crash
    expect(report.problem).toMatch(/EACCES/u);

    expect(
      report.parts.find(({ name }) => name === "agent-block")
    ).toMatchObject({
      detail: expect.stringMatching(/EACCES/u) as unknown,
      state: "outdated",
    });
  });

  test.each([
    { change: undefined, description: "nothing changed", isFailing: false },
    {
      change: { filePath: "AGENTS.md", text: STALE_BLOCK },
      description: "an old agent block",
      isFailing: true,
    },
    {
      change: { filePath: "AGENTS.md", text: "# Agents\n" },
      description: "no agent block",
      isFailing: true,
    },
    {
      change: { filePath: skillFilePath("okf-record"), text: "# Mine\n" },
      description: "a skill okf init didn't write",
      isFailing: true,
    },
    {
      change: {
        filePath: ".gitattributes",
        text: LINES.replace("docs", "old"),
      },
      description: "old .gitattributes lines",
      isFailing: true,
    },
    {
      change: { filePath: COPILOT_PATH, text: STALE_BLOCK },
      description: "an old Copilot block",
      isFailing: true,
    },
    {
      change: { filePath: COPILOT_PATH, text: "# Rules\n" },
      description: "a Copilot file that never had the block",
      isFailing: false,
    },
    {
      change: { filePath: SETTINGS, text: "{}" },
      description: "no Claude Code hook",
      isFailing: false,
    },
    {
      change: { filePath: SETTINGS, text: renderHook(`old ${COMMAND}`) },
      description: "an old Claude Code hook",
      isFailing: true,
    },
  ])(
    "agrees with okf init --check with $description",
    async ({ change, isFailing }) => {
      // Given - a repo with the default parts, then the change
      await runInit("--bundle", "docs/decisions", "--by", "human:x");

      if (change !== undefined) {
        repo.write(change.filePath, change.text);
      }

      // When - checking, then listing
      const code = await runInit("--check");
      infos.length = 0;
      await runInit("--list", "--format", "json");

      // Then - --check fails exactly when a part it checks has a gap
      const { parts } = JSON.parse(String(infos[0])) as PartsReport;

      const gaps = parts.filter(
        ({ name, state }) =>
          CHECKED.has(name) &&
          (state === "outdated" || (state === "missing" && !OPTIONAL.has(name)))
      );

      expect(code !== EXIT_CODES.ok).toBe(isFailing);
      expect(gaps.length > 0).toBe(isFailing);
    }
  );
});

describe("formatPartsReport", () => {
  test("lines the parts up, with each step beneath", () => {
    // Given - a repo with none of the parts
    const lines = formatPartsReport(build()).split("\n");

    // When/Then - the version, the first part and its step, then the advice
    expect(lines.slice(0, 4)).toStrictEqual([
      "okf-tools 9.8.7. This repo doesn't have it.",
      "",
      "missing         okf-tools             not in the root package.json",
      "                                      → npm install --save-dev @jjloneman/okf-tools@9.8.7",
    ]);

    expect(lines.slice(-3)).toStrictEqual([
      "",
      "A missing part may be a choice: check this repo's records first.",
      "Do the okf-tools step first, since the other steps run the repo's own copy.",
    ]);
  });

  test("says how to ask the latest release once the repo is current", () => {
    // Given - a repo with the running version
    repo.write(
      "package.json",
      JSON.stringify({ devDependencies: { "@jjloneman/okf-tools": RUNNING } })
    );

    // When - formatting its report
    const lines = formatPartsReport(build()).split("\n");

    // Then - the version, and the command to look further
    expect(lines[0]).toBe("okf-tools 9.8.7. This repo has 9.8.7.");

    expect(lines.at(-1)).toBe(
      "This covers okf-tools 9.8.7; for the latest release, run npx --yes -p @jjloneman/okf-tools@latest okf init --list"
    );
  });

  test("puts a package.json it can't read first", () => {
    // Given - one that isn't JSON
    repo.write("package.json", "[]");

    // When/Then - the fix comes before the parts
    expect(formatPartsReport(build()).split("\n").slice(0, 5)).toStrictEqual([
      "okf-tools 9.8.7. This repo's version can't be read.",
      "",
      "Fix the okf config first: package.json must hold a JSON object.",
      "The parts that depend on it weren't checked.",
      "",
    ]);
  });

  test("keeps control codes in the repo's text out of the terminal", () => {
    // Given - a version with an escape code in it
    repo.write(
      "package.json",
      JSON.stringify({
        devDependencies: { "@jjloneman/okf-tools": "file:\u001B[31mx" },
      })
    );

    // When/Then - it's gone from the report
    expect(formatPartsReport(build())).not.toContain("\u001B");
  });
});

describe("reportOptionalParts", () => {
  /** Report on the scratch repo, as a fabricated release would. */
  function report(repoRoot = repo.root): void {
    reportOptionalParts({
      binPath: PACKAGE_ENTRY,
      output: createOutput("okf"),
      readStamp: fakeStamp,
      repoRoot,
      running: RUNNING,
    });
  }

  /** Configure every optional part but the sign-off from GitHub. */
  function setUpOptional(): void {
    repo.write(
      "package.json",
      JSON.stringify({
        okf: {
          bundles: ["docs/decisions"],
          rules: "recommended",
          signers: { x: "human:x" },
          verifiedBy: "human:x",
        },
      })
    );

    repo.write(SETTINGS, renderHook(COMMAND));

    repo.write(
      ".github/workflows/ci.yml",
      "jobs:\n  okf:\n    uses: jjloneman/okf-tools/.github/workflows/okf-check.yml@abc\n    with:\n      review-comments: true\n  dashboard:\n    uses: jjloneman/okf-tools/.github/workflows/okf-dashboard.yml@abc\n"
    );
  }

  test("counts one part in the singular", () => {
    // Given - everything but the sign-off from GitHub
    setUpOptional();

    // When - reporting
    report();

    // Then - one line
    expect(infos).toStrictEqual([
      "[okf] 1 optional part is off; run okf init --list to see it.",
    ]);
  });

  test("says nothing when every optional part is on", () => {
    // Given - the sign-off from GitHub too
    setUpOptional();

    repo.write(
      ".github/workflows/sign-off.yml",
      "jobs:\n  okf:\n    uses: jjloneman/okf-tools/.github/workflows/okf-sign-off.yml@abc\n"
    );

    // When - reporting
    report();

    // Then - no line
    expect(infos).toStrictEqual([]);
  });

  test("says nothing when the repo can't be read", () => {
    // When - reporting on a folder that isn't there
    report(path.join(repo.root, "gone"));

    // Then - no line, and no error
    expect(infos).toStrictEqual([]);
    expect(errors).toStrictEqual([]);
  });
});
