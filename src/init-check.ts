/*
 * `okf init --check`: say whether each file `okf init` writes, and the
 * clone's git config, is current, writing nothing.
 *
 * - Of the okf config it checks only `okf.config.json`'s `$schema`, which
 *   `okf init` keeps on the running release.
 */

import type { MergeSetting } from "./merge-config.ts";
import type { Output } from "./output.ts";

import { findBlock, writeBlock } from "./agent-block.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { checkSchema } from "./init-config.ts";
import { checkClaudeHook, type HookPlan } from "./init-hook.ts";
import { checkGitattributes, checkSettings } from "./init-merge.ts";
import { reportSkipped, type RunSkips } from "./init-skip.ts";
import {
  type CallerTargets,
  checkCallers,
  type WorkflowsAsk,
} from "./init-workflows.ts";
import { readReleaseStamp } from "./release-stamp.ts";
import { judgeSkill, type Skill } from "./skills.ts";

/** How an instruction file stands against the current okf block. */
export type BlockState =
  | {
      /**
       * The markers can't bound one block; `problem` says why.
       *
       * @example "malformed"
       */
      kind: "malformed";

      /**
       * Why, after the file's name.
       *
       * @example "has an okf:start marker but no okf:end"
       */
      problem: string;
    }
  | {
      /**
       * Whether the block is current, out of date, or absent, or the file
       * itself is missing.
       *
       * @example "stale"
       */
      kind: "absent" | "current" | "missing" | "stale";
    };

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

/** What keeps a file's block from being current, after its name. */
const BLOCK_PROBLEMS = {
  absent: "has no okf block; run okf init to add it.",
  missing: "doesn't exist; run okf init to write it.",
  stale: "has an out-of-date okf block; run okf init to refresh it.",
} as const;

/** What keeps a skill from being current, after its file's name. */
export const SKILL_PROBLEMS = {
  foreign:
    "wasn't written by okf init, so it's left alone; move it, then run okf init to install the skill.",
  missing: "doesn't exist; run okf init to write it.",
  stale: "is out of date; run okf init to refresh it.",
} as const;

/**
 * Say whether `okf.config.json`'s `$schema` is current, when it's one
 * okf-tools wrote, each target holds the current block, each skill is current,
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

  /**
   * The parts the repo leaves out, and the setting that lists them.
   *
   * @example `{ parts: ["merge-driver"], setting: "the setting" }`
   */
  skips: RunSkips;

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
    skips,
    targets,
  } = params;
  reportSkipped({ output, repoRoot, skips });

  // First, as `okf init` writes the config first.
  let isCurrent = checkSchema({
    output,
    readStamp: readReleaseStamp,
    repoRoot,
  });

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
    skips.parts.includes("merge-driver") ||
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

/**
 * Judge an instruction file against the current okf block.
 *
 * @param text - the file's text, or `undefined` when there's none.
 */
export function judgeBlock(text: string | undefined): BlockState {
  if (text === undefined) {
    return { kind: "missing" };
  }

  const update = writeBlock(text);

  if (!update.isOk) {
    return { kind: "malformed", problem: update.problem };
  }

  if (findBlock(text).kind === "absent") {
    return { kind: "absent" };
  }

  return { kind: update.text === text ? "current" : "stale" };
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
  const state = judgeBlock(text);

  if (state.kind === "malformed") {
    return `${state.problem}; fix the markers by hand.`;
  }

  return state.kind === "current" ? undefined : BLOCK_PROBLEMS[state.kind];
}
