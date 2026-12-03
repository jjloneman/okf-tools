/*
 * The half of `okf init` that adds `okf hook` to Claude Code's project
 * settings, `.claude/settings.json`, as a `PostToolUse` hook on `Edit` and
 * `Write`, or checks it's there.
 *
 * - The hook is okf's when its command ends with `HOOK_MARKER`, a shell
 *   comment, so a refresh finds it again whatever the command before it
 *   says, and leaves every other hook alone.
 *
 * - Only the `hooks` member is rewritten, with `json-member.ts`; every other
 *   setting keeps its text. Inside `hooks`, an okf hook's command is
 *   refreshed in place, keeping its matcher and timeout, or a new entry is
 *   added after the others.
 *
 * - The shape is the one Claude Code's hooks reference gives
 *   (https://code.claude.com/docs/en/hooks#configuration).
 */
import { existsSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { isPlainObject } from "./config.ts";
import { writeJsonMember } from "./json-member.ts";
import { findSourceEntry, PACKAGE_BIN, quoteForShell } from "./merge-config.ts";
import { describeError } from "./output.ts";
import { readRepoFile } from "./repo-file.ts";

/** What `.claude/settings.json` holds of okf's hook, and its next text. */
export type HookPlan = {
  /**
   * Whether the file exists yet.
   *
   * @example false
   */
  isNew: boolean;

  /**
   * Whether the settings hold no okf hook, hold the current one, or hold
   * one whose command is out of date.
   *
   * @example "absent"
   */
  state: "absent" | "current" | "stale";

  /**
   * The file's text with the current hook in it.
   *
   * @example `"{\n  \"hooks\": { … }\n}\n"`
   */
  text: string;
};

/** Claude Code's project settings, which `--claude-hook` writes the hook to. */
export const CLAUDE_SETTINGS_PATH = ".claude/settings.json";

/**
 * The shell comment that ends okf's hook command, which `okf init` finds it
 * by; Claude Code runs a command through `sh -c`, which skips it.
 */
export const HOOK_MARKER = "# okf init --claude-hook";

/**
 * The hook event `okf hook` runs after, which names the settings list it
 * sits in and its answer to Claude Code.
 */
export const HOOK_EVENT = "PostToolUse";

/** The tools whose writes `okf hook` checks, as a Claude Code matcher. */
const HOOK_MATCHER = "Edit|Write";

/**
 * How long Claude Code waits for the hook, in seconds, before it stops it,
 * in place of its 600-second default, so a git call that hangs can't hold
 * an edit for 10 minutes; a check of one record takes about a second.
 */
const HOOK_TIMEOUT_SECONDS = 30;

/**
 * The variable Claude Code sets to the project's root for a hook's command,
 * which keeps the command working when the agent's shell changes folder.
 */
const PROJECT_DIR = '"$CLAUDE_PROJECT_DIR"';

/** What `okf init` says when the settings hold the current hook. */
export const HOOK_UP_TO_DATE =
  ".claude/settings.json's okf hook is up to date.";

/** What keeps the settings from holding the current hook, after the file. */
const HOOK_PROBLEMS = {
  absent: "has no okf hook; run okf init --claude-hook to add it.",
  missing: "doesn't exist; run okf init --claude-hook to write it.",
  stale: "has an out-of-date or repeated okf hook; run okf init to refresh it.",
} as const;

/**
 * Build the hook's command: okf as the clone runs it, from the project's
 * root, then `hook` and the marker.
 *
 * - The package's bin runs only when it's installed, so a clone before its
 *   install doesn't show a hook error after every edit.
 *
 * - In a repo that holds the source of the okf running, as okf-tools does,
 *   it runs that source through node, as the merge driver does, once the
 *   dependencies it imports are installed.
 */
export function buildHookCommand(params: {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const entry = findSourceEntry(params);
  const bin = `${PROJECT_DIR}/${PACKAGE_BIN}`;
  const [guard, okf] =
    entry === undefined
      ? [`-x ${bin}`, bin]
      : [
          `-d ${PROJECT_DIR}/node_modules`,
          `node ${PROJECT_DIR}/${quoteForShell(entry)}`,
        ];

  return `if [ ${guard} ]; then ${okf} hook; fi ${HOOK_MARKER}`;
}

/**
 * Say whether the settings hold the current okf hook, writing nothing.
 *
 * @returns whether they do, or `true` when the hook isn't checked.
 */
export function checkClaudeHook(params: {
  /**
   * The hook's plan, or `undefined` when it isn't checked.
   *
   * @example `{ isNew: false, state: "current", text: "{}" }`
   */
  hook: HookPlan | undefined;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;
}): boolean {
  const { hook, output } = params;

  if (hook === undefined) {
    return true;
  }

  if (hook.state === "current") {
    output.info(HOOK_UP_TO_DATE);

    return true;
  }

  const problem =
    hook.state === "absent" && hook.isNew ? "missing" : hook.state;

  output.error(`${CLAUDE_SETTINGS_PATH} ${HOOK_PROBLEMS[problem]}`);

  return false;
}

/**
 * Say why the hook's command would run nothing yet, since it runs okf only
 * once the repo installs it, as a global install or `npx` doesn't.
 *
 * @returns what to do, or `undefined` when the okf it runs is installed.
 */
export function findMissingInstall(params: {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { repoRoot } = params;
  const isSource = findSourceEntry(params) !== undefined;
  const installed = path.join(
    repoRoot,
    isSource ? "node_modules" : PACKAGE_BIN
  );

  if (existsSync(installed)) {
    return undefined;
  }

  return isSource
    ? "okf hook runs nothing until this repo's dependencies are installed; run your package manager's install."
    : `okf hook runs nothing until this repo installs okf-tools, at ${PACKAGE_BIN}; add @jjloneman/okf-tools as a dev dependency.`;
}

/**
 * Plan `.claude/settings.json` with the current okf hook in it.
 *
 * - The file is read as the instruction files are, so one linked from
 *   outside the repo is refused rather than written through.
 *
 * @returns the plan, or why the file can't hold the hook: it isn't a JSON
 *   object, or its `hooks` or `hooks.PostToolUse` has another shape than
 *   Claude Code reads.
 */
export function planClaudeHook(params: {
  /** The hook's command, from `buildHookCommand`. @example "okf hook" */
  command: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<HookPlan> {
  const { command, repoRoot } = params;
  const read = readRepoFile({ filePath: CLAUDE_SETTINGS_PATH, repoRoot });

  if (!read.isOk) {
    return read;
  }

  const text = read.value;
  const settings = parseSettings(text);

  if (!settings.isOk) {
    return settings;
  }

  const hooks = settings.value.hooks ?? {};

  if (!isPlainObject(hooks)) {
    return {
      isOk: false,
      reason: `${CLAUDE_SETTINGS_PATH}'s hooks isn't an object; fix it by hand, then run okf init again.`,
    };
  }

  const groups = hooks[HOOK_EVENT] ?? [];

  if (!Array.isArray(groups)) {
    return {
      isOk: false,
      reason: `${CLAUDE_SETTINGS_PATH}'s hooks.${HOOK_EVENT} isn't a list; fix it by hand, then run okf init again.`,
    };
  }

  const items: unknown[] = groups;
  const state = judgeHook({
    command,
    commands: items.flatMap(listOkfCommands),
  });

  const next =
    state === "absent"
      ? [
          ...items,
          {
            hooks: [
              { command, timeout: HOOK_TIMEOUT_SECONDS, type: "command" },
            ],
            matcher: HOOK_MATCHER,
          },
        ]
      : refreshGroups({ command, groups: items });

  const value = { ...hooks, [HOOK_EVENT]: next };

  return {
    isOk: true,
    value: {
      isNew: text === undefined,
      state,
      text:
        text === undefined || Object.keys(settings.value).length === 0
          ? `${JSON.stringify({ hooks: value }, undefined, 2)}\n`
          : writeJsonMember({ key: "hooks", text, value }),
    },
  };
}

/**
 * Plan the okf hook when `okf init` handles it: under `--claude-hook`, or
 * when the settings already hold one, so a refresh doesn't depend on
 * remembering the flag.
 *
 * - Settings nobody asked for that can't hold the hook are skipped, not
 *   refused, as an unasked Copilot file is.
 *
 * @returns the plan, `undefined` when the hook isn't handled, or why the
 *   settings asked for can't hold it.
 */
export function readHookTarget(params: {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** Whether `--claude-hook` asked for the hook. @example true */
  isAsked: boolean;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<HookPlan | undefined> {
  const { binPath, isAsked, repoRoot } = params;
  const plan = planClaudeHook({
    command: buildHookCommand({ binPath, repoRoot }),
    repoRoot,
  });

  if (isAsked) {
    return plan;
  }

  return {
    isOk: true,
    value: plan.isOk && plan.value.state !== "absent" ? plan.value : undefined,
  };
}

/** Whether a hook handler is okf's: a command that ends with the marker. */
function isOkfHandler(handler: unknown): handler is {
  /** The handler's shell command. @example "okf hook # okf init" */
  command: string;
} & Record<string, unknown> {
  return (
    isPlainObject(handler) &&
    handler.type === "command" &&
    typeof handler.command === "string" &&
    handler.command.trimEnd().endsWith(HOOK_MARKER)
  );
}

/**
 * Judge the okf hook's state from the commands of okf's handlers: current
 * only when there's one, with the current command.
 */
function judgeHook(params: {
  /** The current command. @example "okf hook # okf init" */
  command: string;

  /** The commands of okf's handlers in the settings. @example [] */
  commands: readonly string[];
}): HookPlan["state"] {
  const { command, commands } = params;

  if (commands.length === 0) {
    return "absent";
  }

  // A second okf hook, as two branches' merged settings hold, runs the check
  // twice, so it's stale until the refresh drops it.
  return commands.length === 1 && commands[0] === command ? "current" : "stale";
}

/** List the commands of okf's handlers in one matcher group. */
function listOkfCommands(group: unknown): string[] {
  if (!isPlainObject(group) || !Array.isArray(group.hooks)) {
    return [];
  }

  const handlers: unknown[] = group.hooks;

  return handlers.filter(isOkfHandler).map(({ command }) => command);
}

/**
 * Read the settings' text as a JSON object; a missing file reads as an
 * empty one.
 */
function parseSettings(
  text: string | undefined
): Outcome<Record<string, unknown>> {
  if (text === undefined) {
    return { isOk: true, value: {} };
  }

  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch (error) {
    return {
      isOk: false,
      reason: `${CLAUDE_SETTINGS_PATH} isn't valid JSON (${describeError(error)}); fix it by hand, then run okf init again.`,
    };
  }

  return isPlainObject(value)
    ? { isOk: true, value }
    : {
        isOk: false,
        reason: `${CLAUDE_SETTINGS_PATH} doesn't hold a JSON object; fix it by hand, then run okf init again.`,
      };
}

/**
 * Refresh the okf hook in the matcher groups: the first okf handler takes
 * the current command, and any other is dropped, with a group it leaves
 * empty.
 */
function refreshGroups(params: {
  /** The current command. @example "okf hook # okf init" */
  command: string;

  /**
   * The matcher groups, as the settings hold them.
   *
   * @example `[{ hooks: [], matcher: "Edit|Write" }]`
   */
  groups: readonly unknown[];
}): unknown[] {
  const { command, groups } = params;
  let hasKept = false;

  return groups.flatMap((group) => {
    if (!isPlainObject(group) || !Array.isArray(group.hooks)) {
      return [group];
    }

    const handlers: unknown[] = group.hooks;
    const kept = handlers.flatMap((handler) => {
      if (!isOkfHandler(handler)) {
        return [handler];
      }

      if (hasKept) {
        return [];
      }

      hasKept = true;

      return [{ ...handler, command }];
    });

    return kept.length === 0 && handlers.length > 0
      ? []
      : [{ ...group, hooks: kept }];
  });
}
