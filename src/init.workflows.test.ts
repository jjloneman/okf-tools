import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { EMPTY_PACKAGE_JSON } from "#test/repo";
import {
  CHECK_PATH,
  DASHBOARD_PATH,
  FAKE_STAMP,
  renderDashboard,
  SIGN_OFF_PATH,
} from "#test/workflows";

import { EXIT_CODES } from "./exit-codes.ts";
import { CHECK_WORKFLOW } from "./reusable-workflows.ts";
import {
  DEFAULT_CHECK_INPUTS,
  defaultChoices,
  renderCaller,
} from "./workflow-callers.ts";

vi.mock(import("./release-stamp.ts"), async (importOriginal) => {
  const { FAKE_STAMP: stamp } = await import("#test/workflows");

  return {
    ...(await importOriginal()),
    readReleaseStamp: () => ({ isOk: true, value: stamp }),
  };
});

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(EMPTY_PACKAGE_JSON);

beforeEach(() => {
  repo.write("docs/decisions/index.md", "# Decisions\n");
});

/**
 * Link one of the scratch repo's callers to a file in a new folder outside
 * it.
 *
 * @returns the outside folder's real path; remove it when done.
 */
function linkFileOutside(filePath: string): string {
  const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));
  const target = path.join(outside, "caller.yml");

  writeFileSync(target, "name: Outside\n");
  mkdirSync(path.join(repo.root, ".github/workflows"), { recursive: true });
  symlinkSync(target, path.join(repo.root, filePath));

  return outside;
}

/**
 * Link the scratch repo's `.github/workflows` to a new folder outside it.
 *
 * @returns the outside folder's real path; remove it when done.
 */
function linkWorkflowsOutside(): string {
  const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));

  mkdirSync(path.join(repo.root, ".github"), { recursive: true });
  symlinkSync(outside, path.join(repo.root, ".github/workflows"));

  return outside;
}

/** Run `okf init` from the repo root. */
function runInit(args: readonly string[]): Promise<number> {
  return runOkf({ args: ["init", ...args], cwd: repo.root });
}

describe("okf init --workflows", () => {
  test("writes the check caller, pinned to the installed release", async () => {
    // Given - a repo with no caller

    // When - initializing with --workflows
    const code = await runInit(["--bundle", "docs/decisions", "--workflows"]);

    // Then - the default check caller written, saying so
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toContain(`[okf] Created ${CHECK_PATH}.`);

    expect(repo.read(CHECK_PATH)).toBe(
      renderCaller({
        choices: defaultChoices({
          inputs: DEFAULT_CHECK_INPUTS,
          workflow: CHECK_WORKFLOW,
        }),
        stamp: FAKE_STAMP,
        workflow: CHECK_WORKFLOW,
      })
    );
  });

  test("refuses a caller it didn't write, writing nothing else", async () => {
    // Given - a check caller someone wrote by hand
    repo.write(CHECK_PATH, "name: Mine\n");

    // When - initializing with --workflows
    const code = await runInit(["--bundle", "docs/decisions", "--workflows"]);

    // Then - a refusal, with no other file written
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      `[okf] ${CHECK_PATH} wasn't written by okf init, so it's left alone; move it, then run okf init again to write it. Nothing was written.`,
    ]);

    expect(existsSync(path.join(repo.root, "AGENTS.md"))).toBe(false);
    expect(repo.read("package.json")).toBe(EMPTY_PACKAGE_JSON);
    expect(repo.read(CHECK_PATH)).toBe("name: Mine\n");
  });
});

describe("okf init --dashboard", () => {
  test("writes the dashboard caller alone, which --check then passes", async () => {
    // Given - a repo with no caller

    // When - initializing with --dashboard, then checking
    const code = await runInit(["--bundle", "docs/decisions", "--dashboard"]);
    const checked = await runInit(["--check", "--dashboard"]);

    // Then - the default dashboard caller, current, and no check caller
    expect([code, checked]).toStrictEqual([EXIT_CODES.ok, EXIT_CODES.ok]);
    expect(errors).toStrictEqual([]);
    expect(infos).toContain(`[okf] Created ${DASHBOARD_PATH}.`);
    expect(infos).toContain(`[okf] ${DASHBOARD_PATH} is up to date.`);
    expect(repo.read(DASHBOARD_PATH)).toBe(renderDashboard());
    expect(existsSync(path.join(repo.root, CHECK_PATH))).toBe(false);
  });
});

describe("okf init --check --workflows", () => {
  test("passes after okf init --workflows", async () => {
    // Given - a repo initialized with --workflows
    await runInit(["--bundle", "docs/decisions", "--workflows"]);
    infos.length = 0;

    // When - checking with --workflows
    const code = await runInit(["--check", "--workflows"]);

    // Then - current, the caller included
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toContain(`[okf] ${CHECK_PATH} is up to date.`);
  });

  test("fails a caller whose pin was edited by hand", async () => {
    // Given - a repo initialized with --workflows, then the pin changed
    await runInit(["--bundle", "docs/decisions", "--workflows"]);

    repo.write(
      CHECK_PATH,
      repo.read(CHECK_PATH).replace(FAKE_STAMP.commit, "f".repeat(40))
    );

    // When - checking with --workflows
    const code = await runInit(["--check", "--workflows"]);

    // Then - it fails, saying why
    expect(code).toBe(EXIT_CODES.failure);

    expect(errors).toStrictEqual([
      `[okf] ${CHECK_PATH} isn't pinned to okf-tools ${FAKE_STAMP.version}'s release commit, ${FAKE_STAMP.commit}; run okf init to refresh it.`,
    ]);
  });

  test("passes with no flag and no caller, as before", async () => {
    // Given - a repo initialized without --workflows
    await runInit(["--bundle", "docs/decisions"]);
    infos.length = 0;

    // When - checking with no flag
    const code = await runInit(["--check"]);

    // Then - current, with nothing said of the callers
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos.join("\n")).not.toContain("caller");
  });
});

describe("okf init with .github/workflows linked from outside the repo", () => {
  test.each([
    {
      args: ["--bundle", "docs/decisions", "--workflows"],
      description: "writing",
    },
    { args: ["--check", "--workflows"], description: "checking" },
  ])("refuses $description the callers", async ({ args }) => {
    // Given - .github/workflows linked to a folder outside the repo
    const outside = linkWorkflowsOutside();

    try {
      // When - running okf init with --workflows
      const code = await runInit(args);

      // Then - a refusal naming the link, and nothing written outside
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        `[okf] ${CHECK_PATH} leads through a symlink to ${outside}, outside the repo; okf init writes only inside it.`,
      ]);

      expect(readdirSync(outside)).toStrictEqual([]);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  test.each([
    { args: ["--bundle", "docs/decisions"], description: "writing" },
    { args: ["--check"], description: "checking" },
  ])("goes on $description with no flag", async ({ args }) => {
    // Given - an initialized repo, then .github/workflows linked outside it
    await runInit(["--bundle", "docs/decisions"]);
    errors.length = 0;

    const outside = linkWorkflowsOutside();

    try {
      // When - running okf init with no flag for the callers
      const code = await runInit(args);

      // Then - it succeeds, leaving the callers out
      expect(code).toBe(EXIT_CODES.ok);
      expect(errors).toStrictEqual([]);
      expect(readdirSync(outside)).toStrictEqual([]);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });
});

describe("okf init with one caller's path linked from outside the repo", () => {
  test.each([
    { args: ["--bundle", "docs/decisions"], description: "refreshes" },
    { args: ["--check"], description: "checks" },
  ])(
    "$description the check caller when only the sign-off path leads outside",
    async ({ args }) => {
      // Given - a repo initialized with --workflows, then the sign-off path
      // linked outside it
      await runInit(["--bundle", "docs/decisions", "--workflows"]);
      infos.length = 0;

      const outside = linkFileOutside(SIGN_OFF_PATH);

      try {
        // When - running okf init with no flag for the callers
        const code = await runInit(args);

        // Then - it succeeds, the check caller current
        expect(code).toBe(EXIT_CODES.ok);
        expect(errors).toStrictEqual([]);
        expect(infos).toContain(`[okf] ${CHECK_PATH} is up to date.`);
      } finally {
        rmSync(outside, { force: true, recursive: true });
      }
    }
  );

  test("refuses a check path leading outside beside the sign-off caller", async () => {
    // Given - a repo initialized with both callers, then the check caller
    // replaced by a link outside it
    await runInit([
      "--bundle",
      "docs/decisions",
      "--sign-off-environment",
      "okf-sign-off",
    ]);

    rmSync(path.join(repo.root, CHECK_PATH));
    errors.length = 0;

    const outside = linkFileOutside(CHECK_PATH);

    try {
      // When - running okf init with no flag
      const code = await runInit(["--bundle", "docs/decisions"]);

      // Then - a refusal naming the link
      expect(code).toBe(EXIT_CODES.failure);

      expect(errors).toStrictEqual([
        `[okf] ${CHECK_PATH} leads through a symlink to ${path.join(outside, "caller.yml")}, outside the repo; okf init writes only inside it.`,
      ]);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  test("passes a check caller offering the checkbox when the sign-off path leads outside", async () => {
    // Given - a repo initialized with a check caller offering the checkbox,
    // then the sign-off path linked outside it
    await runInit(["--bundle", "docs/decisions", "--workflows"]);

    repo.write(
      CHECK_PATH,
      repo
        .read(CHECK_PATH)
        .replace(
          "review-comments: true",
          "review-comments: true\n      sign-off-checkbox: true"
        )
    );

    infos.length = 0;

    const outside = linkFileOutside(SIGN_OFF_PATH);

    try {
      // When - checking with no flag
      const code = await runInit(["--check"]);

      // Then - current, the link counting as the repo's own sign-off caller
      expect(code).toBe(EXIT_CODES.ok);
      expect(errors).toStrictEqual([]);
      expect(infos).toContain(`[okf] ${CHECK_PATH} is up to date.`);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });
});
