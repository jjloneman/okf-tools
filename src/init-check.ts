/*
 * `okf init --check`: say whether each file `okf init` writes, and the
 * clone's git config, is current, writing nothing.
 */

import type { InitPartName } from "./init-parts.ts";
import type { MergeSetting } from "./merge-config.ts";
import type { Output } from "./output.ts";

import { findBlock, writeBlock } from "./agent-block.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { checkClaudeHook, type HookPlan } from "./init-hook.ts";
import { checkGitattributes, checkSettings } from "./init-merge.ts";
import { reportSkipped } from "./init-skip.ts";
import {
  type CallerTargets,
  checkCallers,
  type WorkflowsAsk,
} from "./init-workflows.ts";
import { judgeSkill, type Skill } from "./skills.ts";

/** A skill's `SKILL.md`, as installed in the repo. */
export type SkillTarget = {
  /**
   * The file, from the repo root, with `/` separators.
   *
   * @example ".claude/skills/okf-record/SKILL.md"
   */
  filePath: string;

  /**
   * The file's text, or `undefined` when it doesn't exist.
   *
   * @example `"---\nname: okf-record\n…"`
   */
  installed: string | undefined;

  /**
   * The skill as this version writes it.
   *
   * @example `SKILLS[0]`
   */
  skill: Skill;
};

/** An instruction file the block goes in, read from the repo. */
export type Target = {
  /**
   * The file, from the repo root, with `/` separators.
   *
   * @example "AGENTS.md"
   */
  filePath: string;

  /**
   * The file's text, or `undefined` when it doesn't exist.
   *
   * @example `"# Agents\n"`
   */
  text: string | undefined;
};

/** What keeps a skill from being current, after its file's name. */
export const SKILL_PROBLEMS = {
  foreign:
    "wasn't written by okf init, so it's left alone; move it, then run okf init to install the skill.",
  missing: "doesn't exist; run okf init to write it.",
  stale: "is out of date; run okf init to refresh it.",
} as const;

/**
 * Say whether each target holds the current block, each skill is current,
 * `.gitattributes` holds the current lines, the settings hold the current
 * okf hook when they're checked, each workflow caller asked for or written
 * is current, and the clone's git config turns the driver on, writing
 * nothing.
 *
 * - A part the repo skips isn't checked: the caller leaves it out of
 *   `targets`, `skills` and `settings`.
 *
 * @returns `0` when every one is current, else `1`.
 */
export function checkAll(params: {
  /** What the flags ask of the workflow callers. @example `{ isAsked: … }` */
  ask: WorkflowsAsk;

  /** Each workflow caller as read from the repo. @example `{ check: … }` */
  callers: CallerTargets;

  /**
   * The okf hook's plan, or `undefined` when it isn't checked.
   *
   * @example `{ isNew: false, state: "current", text: "{}" }`
   */
  hook: HookPlan | undefined;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The git config to check, none under `--no-git-config`.
   *
   * @example []
   */
  settings: readonly MergeSetting[];

  /**
   * The skills to check, each with its file and what is installed.
   *
   * @example []
   */
  skills: readonly SkillTarget[];

  /** The parts the repo leaves out. @example ["merge-driver"] */
  skippedParts: readonly InitPartName[];

  /** The instruction files to check, each with its text. @example [] */
  targets: readonly Target[];
}): ExitCode {
  const {
    ask,
    callers,
    hook,
    output,
    repoRoot,
    settings,
    skills,
    skippedParts,
    targets,
  } = params;
  let isCurrent = true;

  reportSkipped({ output, repoRoot, skippedParts });

  for (const { filePath, text } of targets) {
    const problem = findCheckProblem(text);

    if (problem === undefined) {
      output.info(`${filePath}'s okf block is up to date.`);
    } else {
      isCurrent = false;
      output.error(`${filePath} ${problem}`);
    }
  }

  for (const { filePath, installed, skill } of skills) {
    const state = judgeSkill({ installed, skill });

    if (state === "current") {
      output.info(`${filePath} is up to date.`);
    } else {
      isCurrent = false;
      output.error(`${filePath} ${SKILL_PROBLEMS[state]}`);
    }
  }

  const hasCurrentLines =
    skippedParts.includes("merge-driver") ||
    checkGitattributes({ output, repoRoot });
  const hasCurrentHook = checkClaudeHook({ hook, output });
  const hasCurrentCallers = checkCallers({
    ask,
    output,
    repoRoot,
    targets: callers,
  });
  const hasCurrentSettings = checkSettings({ output, settings });

  return toExitCode(
    isCurrent &&
      hasCurrentLines &&
      hasCurrentHook &&
      hasCurrentCallers &&
      hasCurrentSettings
  );
}

/** Turn whether everything was current into `--check`'s exit code. */
export function toExitCode(isCurrent: boolean): ExitCode {
  return isCurrent ? EXIT_CODES.ok : EXIT_CODES.failure;
}

/**
 * Say what keeps a file's block from being current.
 *
 * @returns the problem, after the file's name, or `undefined` when current.
 */
function findCheckProblem(text: string | undefined): string | undefined {
  if (text === undefined) {
    return "doesn't exist; run okf init to write it.";
  }

  const update = writeBlock(text);

  if (!update.isOk) {
    return `${update.problem}; fix the markers by hand.`;
  }

  if (findBlock(text).kind === "absent") {
    return "has no okf block; run okf init to add it.";
  }

  return update.text === text
    ? undefined
    : "has an out-of-date okf block; run okf init to refresh it.";
}
