import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { unwrap, useTestRepo } from "#test/repo";

import { run } from "./cli.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import {
  checkClaudeHook,
  CLAUDE_SETTINGS_PATH,
  HOOK_MARKER,
  planClaudeHook,
  readHookTarget,
} from "./init-hook.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo('{ "okf": { "bundles": ["docs/decisions"] } }\n');

/** An `okf` entry outside the repo, so the hook runs the package's bin. */
const PACKAGE_ENTRY = "/elsewhere/node_modules/okf/dist/okf-bin.js";

/** The command `okf init` writes for the package's bin. */
const COMMAND = `if [ -x "$CLAUDE_PROJECT_DIR"/node_modules/.bin/okf ]; then "$CLAUDE_PROJECT_DIR"/node_modules/.bin/okf hook; fi ${HOOK_MARKER}`;

/** The entry `okf init` writes to a settings file that has no okf hook. */
const ENTRY = {
  hooks: [{ command: COMMAND, timeout: 30, type: "command" }],
  matcher: "Edit|Write",
};

/** The lines the run wrote to `console.error`, cleared before each test. */
let errors: string[];

/** The lines the run wrote to `console.log`, cleared before each test. */
let infos: string[];

beforeEach(() => {
  errors = [];
  infos = [];
  vi.spyOn(console, "error").mockImplementation((line: string) =>
    errors.push(line)
  );
  vi.spyOn(console, "log").mockImplementation((line: string) =>
    infos.push(line)
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Plan the settings in the scratch repo for the package's bin. */
function plan(): ReturnType<typeof planClaudeHook> {
  return planClaudeHook({ command: COMMAND, repoRoot: repo.root });
}

/** Run `okf init` from the repo root with the package's bin as its entry. */
function runInit(args: readonly string[]): Promise<number> {
  return run({
    args: ["init", "--no-git-config", ...args],
    cwd: repo.root,
    isInteractive: false,
    program: "okf",
  });
}

describe("planClaudeHook", () => {
  test("creates the settings with the hook when there are none", () => {
    // When - planning a repo with no settings
    const planned = unwrap(plan());

    // Then - a new file holding only the hook
    expect(planned).toStrictEqual({
      isNew: true,
      state: "absent",
      text: `${JSON.stringify({ hooks: { PostToolUse: [ENTRY] } }, undefined, 2)}\n`,
    });
  });

  test("keeps one okf hook of two, dropping a group left empty", () => {
    // Given - two branches' okf hooks, merged, the second beside a lint hook
    const lint = { command: "lint", type: "command" };

    repo.write(
      CLAUDE_SETTINGS_PATH,
      `${JSON.stringify(
        {
          hooks: {
            PostToolUse: [
              ENTRY,
              { hooks: [ENTRY.hooks[0]], matcher: "Write" },
              { hooks: [lint, ENTRY.hooks[0]], matcher: "Edit" },
            ],
          },
        },
        undefined,
        2
      )}\n`
    );

    // When - planning the hook
    const planned = unwrap(plan());

    // Then - stale, then the first hook, and the lint hook alone
    expect(planned.state).toBe("stale");
    expect(JSON.parse(planned.text)).toStrictEqual({
      hooks: {
        PostToolUse: [ENTRY, { hooks: [lint], matcher: "Edit" }],
      },
    });
  });

  test("writes settings that hold nothing out with an indent", () => {
    // Given - settings that are an empty object on one line
    repo.write(CLAUDE_SETTINGS_PATH, "{}\n");

    // When - planning the hook
    const planned = unwrap(plan());

    // Then - the hook, written out as a new file would be
    expect(planned).toStrictEqual({
      isNew: false,
      state: "absent",
      text: `${JSON.stringify({ hooks: { PostToolUse: [ENTRY] } }, undefined, 2)}\n`,
    });
  });

  test("adds the hook after the others, keeping every other setting", () => {
    // Given - settings with permissions, another event, and another
    // PostToolUse hook
    const other = { hooks: [{ command: "lint", type: "command" }] };

    repo.write(
      CLAUDE_SETTINGS_PATH,
      `{\n  "permissions": { "allow": ["Bash(ls)"] },\n  "hooks": {\n    "Stop": [],\n    "PostToolUse": [${JSON.stringify(other)}]\n  }\n}\n`
    );

    // When - planning the hook
    const planned = unwrap(plan());

    // Then - the permissions keep their text, and the hook comes last
    expect(planned.state).toBe("absent");
    expect(planned.isNew).toBe(false);
    expect(
      planned.text.startsWith(
        '{\n  "permissions": { "allow": ["Bash(ls)"] },\n  "hooks": {\n'
      )
    ).toBe(true);
    expect(JSON.parse(planned.text)).toStrictEqual({
      hooks: { PostToolUse: [other, ENTRY], Stop: [] },
      permissions: { allow: ["Bash(ls)"] },
    });
  });

  test("finds the current hook wherever it sits", () => {
    // Given - the current command, under a matcher the person changed
    const text = JSON.stringify({
      hooks: {
        PostToolUse: [
          { hooks: [{ command: COMMAND, type: "command" }], matcher: "Write" },
        ],
      },
    });

    repo.write(CLAUDE_SETTINGS_PATH, text);

    // When/Then - current, and the text unchanged
    expect(unwrap(plan())).toStrictEqual({
      isNew: false,
      state: "current",
      text,
    });
  });

  test("refreshes an old okf command in place, and nothing else", () => {
    // Given - an old okf command with its own timeout, beside another
    // hook, and a group with no hooks list
    const old = { command: `okf hook ${HOOK_MARKER}`, timeout: 5 };

    repo.write(
      CLAUDE_SETTINGS_PATH,
      JSON.stringify({
        hooks: {
          PostToolUse: [
            { matcher: "Bash" },
            {
              hooks: [
                { command: "lint", type: "command" },
                { ...old, type: "command" },
                { command: `x ${HOOK_MARKER}`, type: "http" },
              ],
              matcher: "Edit",
            },
          ],
        },
      })
    );

    // When - planning the hook
    const planned = unwrap(plan());

    // Then - only okf's command changes
    expect(planned.state).toBe("stale");
    expect(JSON.parse(planned.text)).toStrictEqual({
      hooks: {
        PostToolUse: [
          { matcher: "Bash" },
          {
            hooks: [
              { command: "lint", type: "command" },
              { command: COMMAND, timeout: 5, type: "command" },
              { command: `x ${HOOK_MARKER}`, type: "http" },
            ],
            matcher: "Edit",
          },
        ],
      },
    });
  });

  test.each([
    {
      description: "settings that aren't JSON",
      reason:
        /^\.claude\/settings\.json isn't valid JSON \(.+\); fix it by hand, then run okf init again\.$/u,
      text: "{ hooks",
    },
    {
      description: "settings that aren't an object",
      reason: /^\.claude\/settings\.json doesn't hold a JSON object; /u,
      text: "[]",
    },
    {
      description: "hooks that aren't an object",
      reason: /^\.claude\/settings\.json's hooks isn't an object; /u,
      text: '{ "hooks": [] }',
    },
    {
      description: "a PostToolUse that isn't a list",
      reason: /^\.claude\/settings\.json's hooks\.PostToolUse isn't a list; /u,
      text: '{ "hooks": { "PostToolUse": {} } }',
    },
  ])("refuses $description", ({ reason, text }) => {
    // Given - settings Claude Code wouldn't read
    repo.write(CLAUDE_SETTINGS_PATH, text);

    // When/Then - why
    expect(plan()).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(reason) as unknown,
    });
  });

  test("refuses settings linked from outside the repo", () => {
    // Given - settings that are a symlink to a file outside the repo
    const folder = mkdtempSync(path.join(tmpdir(), "okf-settings-"));

    writeFileSync(path.join(folder, "settings.json"), "{}\n");
    repo.write(".claude/.keep", "");
    symlinkSync(
      path.join(folder, "settings.json"),
      path.join(repo.root, CLAUDE_SETTINGS_PATH)
    );

    try {
      // When/Then - refused
      expect(plan().isOk).toBe(false);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });
});

describe("checkClaudeHook", () => {
  test.each([
    {
      description: "the current hook",
      hook: { isNew: false, state: "current" as const, text: "" },
      isExpected: true,
      lines: [`[okf] ${CLAUDE_SETTINGS_PATH}'s okf hook is up to date.`],
    },
    {
      description: "no settings",
      hook: { isNew: true, state: "absent" as const, text: "" },
      isExpected: false,
      lines: [
        `[okf] ${CLAUDE_SETTINGS_PATH} doesn't exist; run okf init --claude-hook to write it.`,
      ],
    },
    {
      description: "settings with no okf hook",
      hook: { isNew: false, state: "absent" as const, text: "" },
      isExpected: false,
      lines: [
        `[okf] ${CLAUDE_SETTINGS_PATH} has no okf hook; run okf init --claude-hook to add it.`,
      ],
    },
    {
      description: "an out-of-date hook",
      hook: { isNew: false, state: "stale" as const, text: "" },
      isExpected: false,
      lines: [
        `[okf] ${CLAUDE_SETTINGS_PATH} has an out-of-date or repeated okf hook; run okf init to refresh it.`,
      ],
    },
  ])("says so of $description", ({ hook, isExpected, lines }) => {
    // When - checking the plan
    const isCurrent = checkClaudeHook({
      hook,
      output: {
        data: () => undefined,
        error: (message) => errors.push(`[okf] ${message}`),
        info: (message) => infos.push(`[okf] ${message}`),
      },
    });

    // Then - whether it's current, and why not
    expect(isCurrent).toBe(isExpected);
    expect([...infos, ...errors]).toStrictEqual(lines);
  });

  test("passes, saying nothing, when the hook isn't checked", () => {
    // When - checking no plan
    const isCurrent = checkClaudeHook({
      hook: undefined,
      output: { data: vi.fn(), error: vi.fn(), info: vi.fn() },
    });

    // Then - current
    expect(isCurrent).toBe(true);
  });
});

describe("readHookTarget", () => {
  test.each([
    { description: "no settings", text: undefined },
    { description: "settings it can't read", text: "{ hooks" },
    { description: "settings with no okf hook", text: "{}" },
  ])("skips $description when not asked", ({ text }) => {
    // Given - settings with no hook to refresh
    if (text !== undefined) {
      repo.write(CLAUDE_SETTINGS_PATH, text);
    }

    // When/Then - nothing to handle
    expect(
      readHookTarget({
        binPath: PACKAGE_ENTRY,
        isAsked: false,
        repoRoot: repo.root,
      })
    ).toStrictEqual({ isOk: true, value: undefined });
  });

  test("handles settings that hold an okf hook, even when not asked", () => {
    // Given - settings holding an old okf hook
    repo.write(
      CLAUDE_SETTINGS_PATH,
      JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              hooks: [{ command: `okf hook ${HOOK_MARKER}`, type: "command" }],
            },
          ],
        },
      })
    );

    // When/Then - the refresh is planned
    expect(
      unwrap(
        readHookTarget({
          binPath: PACKAGE_ENTRY,
          isAsked: false,
          repoRoot: repo.root,
        })
      )?.state
    ).toBe("stale");
  });

  test("refuses settings it can't read when asked", () => {
    // Given - settings that aren't JSON
    repo.write(CLAUDE_SETTINGS_PATH, "{ hooks");

    // When/Then - refused
    expect(
      readHookTarget({
        binPath: PACKAGE_ENTRY,
        isAsked: true,
        repoRoot: repo.root,
      }).isOk
    ).toBe(false);
  });
});

describe("okf init --claude-hook", () => {
  beforeEach(() => {
    repo.write("docs/decisions/index.md", "# Decisions\n");
  });

  test("adds the hook, then checks it's current", async () => {
    // Given - a repo whose settings have no hook
    const before = await runInit(["--check", "--claude-hook"]);

    // When - adding it, then checking again
    const code = await runInit(["--claude-hook"]);
    const after = await runInit(["--check", "--claude-hook"]);

    // Then - the check fails before and passes after, and the file holds
    // the hook
    expect(before).toBe(EXIT_CODES.failure);
    expect(code).toBe(EXIT_CODES.ok);
    expect(after).toBe(EXIT_CODES.ok);
    expect(infos).toContain(`[okf] Created ${CLAUDE_SETTINGS_PATH}.`);
    expect(infos).toContain(
      `[okf] ${CLAUDE_SETTINGS_PATH}'s okf hook is up to date.`
    );
    expect(JSON.parse(repo.read(CLAUDE_SETTINGS_PATH))).toMatchObject({
      hooks: { PostToolUse: [{ matcher: "Edit|Write" }] },
    });
  });

  test("leaves a current hook as it is", async () => {
    // Given - the hook, added
    await runInit(["--claude-hook"]);

    const text = repo.read(CLAUDE_SETTINGS_PATH);

    infos.length = 0;

    // When - running okf init again, without the flag
    const code = await runInit([]);

    // Then - nothing written, and said so
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(CLAUDE_SETTINGS_PATH)).toBe(text);
    expect(infos).toContain(
      `[okf] ${CLAUDE_SETTINGS_PATH}'s okf hook is up to date.`
    );
  });

  test("leaves settings with no okf hook alone without the flag", async () => {
    // Given - settings of the repo's own
    repo.write(CLAUDE_SETTINGS_PATH, "{}\n");

    // When - running okf init without --claude-hook
    const code = await runInit([]);

    // Then - the settings are untouched, and not mentioned
    expect(code).toBe(EXIT_CODES.ok);
    expect(repo.read(CLAUDE_SETTINGS_PATH)).toBe("{}\n");
    expect(infos.join("\n")).not.toContain(CLAUDE_SETTINGS_PATH);
  });

  test("writes nothing when the settings can't hold the hook", async () => {
    // Given - settings that aren't JSON
    repo.write(CLAUDE_SETTINGS_PATH, "{ hooks");

    // When - asking for the hook
    const code = await runInit(["--claude-hook"]);

    // Then - why, and no file written
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("isn't valid JSON");
    expect(infos.join("\n")).not.toContain("Created");
  });
});
