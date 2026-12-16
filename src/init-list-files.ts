/*
 * The rows of `okf init --list` about the files `okf init` writes: the
 * agent block, the skills, the merge driver and the Claude Code hook, each
 * judged by the functions `okf init --check` judges it with.
 */

import type { PartReading } from "./init-list-types.ts";

import { GITATTRIBUTES_PATH, judgeGitattributes } from "./gitattributes.ts";
import { judgeBlock } from "./init-check.ts";
import {
  buildHookCommand,
  CLAUDE_SETTINGS_PATH,
  planClaudeHook,
} from "./init-hook.ts";
import { describeInit, type RepoFacts } from "./init-list-facts.ts";
import { planMergeSettings } from "./merge-config.ts";
import { readRepoFile } from "./repo-file.ts";
import { judgeSkill, skillFilePath, SKILLS } from "./skills.ts";

/**
 * The advice that ends a settings problem, which the row gives as its own
 * steps, since a plain `okf init` never adds the hook.
 */
const HOOK_ADVICE = /; fix it by hand, then run okf init again\.$/u;

/** The instruction file `okf init --copilot` writes the block to. */
export const COPILOT_PATH = ".github/copilot-instructions.md";

/** Judge the okf block in an instruction file, as `okf init --check` does. */
export function readBlock(params: {
  /** What the repo holds. @example readRepoFacts(…) */
  facts: RepoFacts;

  /** The file, from the repo root. @example "AGENTS.md" */
  filePath: string;

  /** The flag that asks for the file, if it needs one. @example "--copilot" */
  flag?: string;
}): PartReading {
  const { facts, filePath, flag } = params;
  const read = readRepoFile({ filePath, repoRoot: facts.repoRoot });

  if (!read.isOk) {
    return { detail: read.reason, next: [], state: "outdated" };
  }

  const state = judgeBlock(read.value);

  if (state.kind === "current") {
    return { detail: filePath, next: [], state: "in-use" };
  }

  if (state.kind === "malformed") {
    return {
      detail: `${filePath} ${state.problem}`,
      next: [`fix the markers in ${filePath} by hand`, describeInit({ facts })],
      state: "outdated",
    };
  }

  if (state.kind === "stale") {
    return {
      detail: `${filePath}'s okf block is out of date`,
      next: [describeInit({ facts })],
      state: "outdated",
    };
  }

  if (flag !== undefined && state.kind === "missing") {
    return { detail: `no ${filePath}`, next: [], state: "not-applicable" };
  }

  return {
    detail:
      state.kind === "missing"
        ? `no ${filePath}`
        : `no okf block in ${filePath}`,
    next: [describeInit({ facts, flags: flag === undefined ? [] : [flag] })],
    state: "missing",
  };
}

/** Judge okf's hook in Claude Code's settings. */
export function readClaudeHook(facts: RepoFacts): PartReading {
  const { binPath, repoRoot } = facts;
  const plan = planClaudeHook({
    command: buildHookCommand({ binPath, repoRoot }),
    repoRoot,
  });

  // Settings that can't be read hold no hook anyone can see, and okf init
  // leaves them alone unless it's asked.
  if (!plan.isOk) {
    return {
      detail: plan.reason.replace(HOOK_ADVICE, ""),
      next: [
        `fix ${CLAUDE_SETTINGS_PATH} by hand`,
        describeInit({ facts, flags: ["--claude-hook"] }),
      ],
      state: "missing",
    };
  }

  if (plan.value.state === "current") {
    return { detail: CLAUDE_SETTINGS_PATH, next: [], state: "in-use" };
  }

  return plan.value.state === "absent"
    ? {
        detail: `no okf hook in ${CLAUDE_SETTINGS_PATH}`,
        next: [describeInit({ facts, flags: ["--claude-hook"] })],
        state: "missing",
      }
    : {
        detail: `${CLAUDE_SETTINGS_PATH}'s okf hook is out of date or repeated`,
        next: [describeInit({ facts })],
        state: "outdated",
      };
}

/**
 * Judge the merge driver: its `.gitattributes` lines, which the repo holds,
 * then the git config, which each clone sets once.
 */
export function readMergeDriver(facts: RepoFacts): PartReading {
  const { binPath, bundles, repoRoot } = facts;

  if (!bundles.isOk) {
    return { detail: bundles.reason, next: [], state: "outdated" };
  }

  const read = readRepoFile({ filePath: GITATTRIBUTES_PATH, repoRoot });

  if (!read.isOk) {
    return { detail: read.reason, next: [], state: "outdated" };
  }

  const lines = judgeGitattributes({
    bundleDirs: bundles.value,
    text: read.value,
  });

  if (lines.kind === "absent") {
    return {
      detail: `no okf lines in ${GITATTRIBUTES_PATH}`,
      next: [describeInit({ facts })],
      state: "missing",
    };
  }

  if (lines.kind === "refused") {
    return {
      detail: `${GITATTRIBUTES_PATH} ${lines.problem}`,
      next: [describeInit({ facts })],
      state: "outdated",
    };
  }

  if (lines.kind === "stale" || bundles.value.length === 0) {
    return {
      detail: `${GITATTRIBUTES_PATH}'s okf lines are out of date`,
      next: [describeInit({ facts })],
      state: "outdated",
    };
  }

  return planMergeSettings({ binPath, repoRoot }).every(
    ({ current, value }) => current === value
  )
    ? {
        detail: `${GITATTRIBUTES_PATH} and this clone's git config`,
        next: [],
        state: "in-use",
      }
    : {
        detail: "this clone's git config isn't set, or is out of date",
        next: [`${facts.okf} init --git-config-only`],
        state: "outdated",
      };
}

/** Judge the okf skills, which are only useful together. */
export function readSkills(facts: RepoFacts): PartReading {
  const { repoRoot } = facts;
  const skills = SKILLS.map((skill) => {
    const filePath = skillFilePath(skill.name);
    const read = readRepoFile({ filePath, repoRoot });

    return {
      filePath,
      reason: read.isOk ? undefined : read.reason,
      state: read.isOk
        ? judgeSkill({ installed: read.value, skill })
        : undefined,
    };
  });
  const refused = skills.find(({ reason }) => reason !== undefined);

  if (refused?.reason !== undefined) {
    return { detail: refused.reason, next: [], state: "outdated" };
  }

  const foreign = skills
    .filter(({ state }) => state === "foreign")
    .map(({ filePath }) => filePath);

  if (foreign.length > 0) {
    return {
      detail: `okf init didn't write ${foreign.join(", ")}`,
      next: [`move ${foreign.join(", ")}`, describeInit({ facts })],
      state: "outdated",
    };
  }

  const currentCount = skills.filter(({ state }) => state === "current").length;

  if (currentCount === SKILLS.length) {
    return {
      detail: `${SKILLS.length} in .claude/skills`,
      next: [],
      state: "in-use",
    };
  }

  return skills.every(({ state }) => state === "missing")
    ? {
        detail: "none in .claude/skills",
        next: [describeInit({ facts })],
        state: "missing",
      }
    : {
        detail: `${SKILLS.length - currentCount} of ${SKILLS.length} in .claude/skills missing or out of date`,
        next: [describeInit({ facts })],
        state: "outdated",
      };
}
