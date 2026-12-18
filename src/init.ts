/*
 * `okf init`: write the `okf` config, the agent-instructions block, the okf
 * skills, the `.gitattributes` lines for the merge driver, and under
 * `--claude-hook` the `okf hook` entry in `.claude/settings.json`, and
 * under `--workflows` and `--dashboard` the reusable workflows' callers,
 * then set the driver in the clone's git config, or, with `--check`, only
 * say whether each is current (`init-check.ts`).
 *
 * - Every file is planned before any is written, so a refusal in one leaves
 *   all of them untouched; the git config is set after the files.
 *
 * - A part `okf.skip` lists is left alone by both (`init-skip.ts`).
 *
 * - `--list` only reports on every part okf-tools offers (`init-list.ts`),
 *   and a run that writes ends by counting the optional ones that are off.
 *
 * - It never commits; the person reviews and commits what it wrote.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";

import { findBlock, writeBlock } from "./agent-block.ts";
import { answerRefusal } from "./cli/run-command.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { findRepoRoot } from "./git.ts";
import { GITATTRIBUTES_PATH } from "./gitattributes.ts";
import {
  checkAll,
  SKILL_PROBLEMS,
  type SkillTarget,
  type Target,
  toExitCode,
} from "./init-check.ts";
import { planConfig } from "./init-config.ts";
import {
  CLAUDE_SETTINGS_PATH,
  findMissingInstall,
  HOOK_UP_TO_DATE,
  type HookPlan,
  readHookTarget,
} from "./init-hook.ts";
import { COPILOT_PATH } from "./init-list-files.ts";
import { reportOptionalParts, runList } from "./init-list.ts";
import {
  checkSettings,
  planGitattributes,
  writeSettings,
} from "./init-merge.ts";
import { AGENTS_PATH, type InitPartName } from "./init-parts.ts";
import { readRunSkips, reportSkipped, type RunSkips } from "./init-skip.ts";
import {
  type CallerTargets,
  planCallers,
  readCallerTargets,
  type WorkflowsAsk,
} from "./init-workflows.ts";
import {
  type MergeSetting,
  OKF_BIN_PATH,
  planMergeSettings,
} from "./merge-config.ts";
import { INIT_USAGE, type InitOptions, parseInitArgs } from "./options/init.ts";
import { describeError, type Output } from "./output.ts";
import { readRepoFile } from "./repo-file.ts";
import { judgeSkill, skillFilePath, SKILLS } from "./skills.ts";
import { spellLikeRepoRoot } from "./working-directory.ts";

/** A file `okf init` will write, and the text it will hold. */
type PlannedWrite = {
  /**
   * The file, from the repo root, with `/` separators.
   *
   * @example "AGENTS.md"
   */
  filePath: string;

  /**
   * Whether the file exists yet.
   *
   * @example true
   */
  isNew: boolean;

  /**
   * The text to write.
   *
   * @example `"# Agents\n\n<!-- okf:start -->\n…"`
   */
  text: string;
};

/**
 * Run `okf init` with its arguments, after the command's name.
 *
 * - Never throws; an unexpected error prints and ends with exit code `1`.
 *
 * @returns the exit code.
 */
export function runInit(params: {
  /**
   * The arguments after `init`.
   *
   * @example `["--bundle", "docs/decisions"]`
   */
  args: readonly string[];

  /**
   * The `okf` entry that's running, which the merge driver runs okf
   * through; this module's sibling unless a test names another.
   *
   * @example "/repo/src/okf-bin.ts"
   */
  binPath?: string;

  /**
   * The directory the command was run from.
   *
   * @example "/repo"
   */
  cwd: string;

  /**
   * Where the run prints its lines.
   *
   * @example `createOutput("okf")`
   */
  output: Output;
}): ExitCode {
  const { args, output } = params;
  const parsed = parseInitArgs(args);

  if (parsed.kind !== "options") {
    return answerRefusal({ output, refusal: parsed, usage: INIT_USAGE });
  }

  try {
    const root = findRepoRoot(params.cwd);

    if (!root.isOk) {
      output.error(root.reason);

      return EXIT_CODES.failure;
    }

    const repoRoot = root.value;
    const cwd = spellLikeRepoRoot({ cwd: params.cwd, repoRoot });
    const { options } = parsed;
    const binPath = params.binPath ?? OKF_BIN_PATH;

    // Before the config is read, since the list reports one it can't read.
    if (options.listFormat !== undefined) {
      return runList({
        binPath,
        format: options.listFormat,
        output,
        repoRoot,
      });
    }

    const skips = readRunSkips({ options, repoRoot });

    // An install runs `--git-config-only`, so a config it can't read, which
    // the package manager doesn't read, says so but never fails it.
    if (!skips.isOk) {
      const isInstall = options.gitConfig === "only" && !options.isCheck;

      output.error(
        isInstall
          ? `${skips.reason} Left this clone's git config alone; fix the okf config, then run okf init --git-config-only.`
          : skips.reason
      );

      return isInstall ? EXIT_CODES.ok : EXIT_CODES.failure;
    }

    const skippedParts = skips.value.parts;
    const isMergeDriverSkipped = skippedParts.includes("merge-driver");

    if (options.gitConfig === "only" && isMergeDriverSkipped) {
      output.info(
        `Left this clone's git config alone, since ${skips.value.setting} names merge-driver.`
      );

      return EXIT_CODES.ok;
    }

    const settings =
      options.gitConfig === "skip" || isMergeDriverSkipped
        ? []
        : planMergeSettings({ binPath, repoRoot });

    if (options.gitConfig === "only") {
      return options.isCheck
        ? toExitCode(checkSettings({ output, settings }))
        : writeSettings({ output, repoRoot, settings });
    }

    const targets = readTargets({ options, repoRoot, skippedParts });

    if (!targets.isOk) {
      output.error(targets.reason);

      return EXIT_CODES.failure;
    }

    const skills = readSkillTargets({ repoRoot, skippedParts });

    if (!skills.isOk) {
      output.error(skills.reason);

      return EXIT_CODES.failure;
    }

    const hook = readHookTarget({
      binPath,
      isAsked: options.shouldWriteClaudeHook,
      repoRoot,
    });

    if (!hook.isOk) {
      output.error(hook.reason);

      return EXIT_CODES.failure;
    }

    const missingInstall =
      hook.value === undefined
        ? undefined
        : findMissingInstall({ binPath, repoRoot });

    if (missingInstall !== undefined) {
      output.info(missingInstall);
    }

    const ask: WorkflowsAsk = {
      isAsked: options.shouldWriteWorkflows,
      isDashboardAsked: options.shouldWriteDashboard,
      signOffEnvironment: options.signOffEnvironment,
    };
    const callers = readCallerTargets({ ask, repoRoot });

    if (!callers.isOk) {
      output.error(callers.reason);

      return EXIT_CODES.failure;
    }

    return options.isCheck
      ? checkAll({
          ask,
          callers: callers.value,
          hook: hook.value,
          output,
          repoRoot,
          settings,
          skills: skills.value,
          skips: skips.value,
          targets: targets.value,
        })
      : writeAll({
          ask,
          binPath,
          callers: callers.value,
          cwd,
          hook: hook.value,
          options,
          output,
          repoRoot,
          settings,
          skills: skills.value,
          skips: skips.value,
          targets: targets.value,
        });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}

/**
 * Read each skill's installed `SKILL.md`, refusing one that can't be
 * written, as the instruction files are; none when the repo skips them.
 */
function readSkillTargets(params: {
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The parts the repo leaves out. @example ["skills"] */
  skippedParts: readonly InitPartName[];
}): Outcome<SkillTarget[]> {
  const { repoRoot, skippedParts } = params;
  const skills: SkillTarget[] = [];

  if (skippedParts.includes("skills")) {
    return { isOk: true, value: skills };
  }

  for (const skill of SKILLS) {
    const filePath = skillFilePath(skill.name);
    const read = readRepoFile({ filePath, repoRoot });

    if (!read.isOk) {
      return read;
    }

    skills.push({ filePath, installed: read.value, skill });
  }

  return { isOk: true, value: skills };
}

/**
 * Read the instruction files the block goes in: `AGENTS.md`, unless the repo
 * skips the agent block, and the Copilot file under `--copilot` or when it
 * already holds a marker.
 *
 * - A file reached through a symlink to outside the repo is refused, so
 *   `okf init` never writes beyond it; a Copilot file that isn't asked for
 *   and can't be read is skipped instead.
 */
function readTargets(params: {
  /** The parsed `okf init` flags. @example `{ isCheck: false, … }` */
  options: InitOptions;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The parts the repo leaves out. @example ["agent-block"] */
  skippedParts: readonly InitPartName[];
}): Outcome<Target[]> {
  const { options, repoRoot, skippedParts } = params;
  const targets: Target[] = [];
  const filePaths = skippedParts.includes("agent-block")
    ? [COPILOT_PATH]
    : [AGENTS_PATH, COPILOT_PATH];

  for (const filePath of filePaths) {
    const isAsked = filePath === AGENTS_PATH || options.shouldWriteCopilot;
    const text = readRepoFile({ filePath, repoRoot });

    // A Copilot file nobody asked for is only looked at, never refused.
    if (!text.isOk && isAsked) {
      return text;
    }

    const isWanted =
      isAsked ||
      (text.isOk &&
        text.value !== undefined &&
        findBlock(text.value).kind !== "absent");

    if (isWanted && text.isOk) {
      targets.push({ filePath, text: text.value });
    }
  }

  return { isOk: true, value: targets };
}

/**
 * Plan the config, every block, and every skill, then write the files that
 * change.
 *
 * - A refusal anywhere writes nothing, a skill someone else wrote included.
 *
 * @returns `0` when every file is written or already current, else `1`.
 */
function writeAll(params: {
  /** What the flags ask of the workflow callers. @example `{ isAsked: … }` */
  ask: WorkflowsAsk;

  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** Each workflow caller as read from the repo. @example `{ check: … }` */
  callers: CallerTargets;

  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /**
   * The okf hook's plan, or `undefined` when it isn't written.
   *
   * @example `{ isNew: true, state: "absent", text: "{}" }`
   */
  hook: HookPlan | undefined;

  /** The parsed `okf init` flags. @example `{ isCheck: false, … }` */
  options: InitOptions;

  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The git config to set after the files, none under `--no-git-config`.
   *
   * @example []
   */
  settings: readonly MergeSetting[];

  /**
   * The skills to install, each with its file and what is installed.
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

  /**
   * The instruction files to write the block to, each with its text.
   *
   * @example []
   */
  targets: readonly Target[];
}): ExitCode {
  const {
    ask,
    binPath,
    callers,
    cwd,
    hook,
    options,
    output,
    repoRoot,
    settings,
    skills,
    skips,
    targets,
  } = params;
  const config = planConfig({ cwd, options, output, repoRoot });

  if (!config.isOk) {
    output.error(config.reason);

    return EXIT_CODES.failure;
  }

  const writes: PlannedWrite[] = [];
  const { filePath: configPath, isNew, text: configText } = config.value;

  if (configText === undefined) {
    output.info(`${configPath}'s okf config is up to date.`);
  } else {
    writes.push({ filePath: configPath, isNew, text: configText });
  }

  for (const { filePath, text } of targets) {
    const update = writeBlock(text ?? "");

    if (!update.isOk) {
      output.error(
        `${filePath} ${update.problem}; fix the markers by hand, then run okf init again. Nothing was written.`
      );

      return EXIT_CODES.failure;
    }

    if (update.text === text) {
      output.info(`${filePath}'s okf block is up to date.`);
    } else {
      writes.push({ filePath, isNew: text === undefined, text: update.text });
    }
  }

  for (const { filePath, installed, skill } of skills) {
    const state = judgeSkill({ installed, skill });

    if (state === "foreign") {
      output.error(
        `${filePath} ${SKILL_PROBLEMS.foreign} Nothing was written.`
      );

      return EXIT_CODES.failure;
    }

    if (state === "current") {
      output.info(`${filePath} is up to date.`);
    } else {
      writes.push({ filePath, isNew: state === "missing", text: skill.text });
    }
  }

  if (!skips.parts.includes("merge-driver")) {
    const attributes = planGitattributes({
      bundleDirs: config.value.bundleDirs,
      repoRoot,
    });

    if (!attributes.isOk) {
      output.error(`${attributes.reason} Nothing was written.`);

      return EXIT_CODES.failure;
    }

    if (attributes.value === undefined) {
      output.info(`${GITATTRIBUTES_PATH}'s okf lines are up to date.`);
    } else {
      writes.push({ filePath: GITATTRIBUTES_PATH, ...attributes.value });
    }
  }

  if (hook?.state === "current") {
    output.info(HOOK_UP_TO_DATE);
  } else if (hook !== undefined) {
    writes.push({
      filePath: CLAUDE_SETTINGS_PATH,
      isNew: hook.isNew,
      text: hook.text,
    });
  }

  const callerWrites = planCallers({
    ask,
    output,
    repoRoot,
    targets: callers,
  });

  if (!callerWrites.isOk) {
    output.error(callerWrites.reason);

    return EXIT_CODES.failure;
  }

  writes.push(...callerWrites.value);

  const written: string[] = [];

  for (const { filePath, isNew, text } of writes) {
    const absolutePath = path.join(repoRoot, filePath);

    try {
      mkdirSync(path.dirname(absolutePath), { recursive: true });
      writeFileSync(absolutePath, text);
    } catch (error) {
      const done = written.length > 0 ? written.join(", ") : "nothing";

      // It's written first, so any later failure leaves `okf.skip` saved.
      if (filePath !== configPath) {
        reportSkipped({ output, repoRoot, skips });
      }

      output.error(
        `Couldn't write ${filePath}: ${describeError(error)} Written before it: ${done}.`
      );

      return EXIT_CODES.failure;
    }

    written.push(filePath);
    output.info(`${isNew ? "Created" : "Updated"} ${filePath}.`);
  }

  // Only once the files are written, so `okf.skip` holds what `--skip` gave.
  reportSkipped({ output, repoRoot, skips });

  const code = writeSettings({ output, repoRoot, settings });

  if (code === EXIT_CODES.ok) {
    reportOptionalParts({ binPath, output, repoRoot });
  }

  return code;
}
