/*
 * The half of `okf init` that turns `okf merge-driver` on: the
 * `.gitattributes` lines naming each bundle's records, and the clone's git
 * config, each checked or written.
 *
 * - The lines are planned with the other files, so a refusal writes nothing;
 *   the git config is set after every file is written.
 */

import type { MergeSetting } from "./merge-config.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { readConfigFilesToWrite } from "./config-files.ts";
import { readOkfConfig, selectBundleDirs } from "./config.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { writeConfigValue } from "./git.ts";
import {
  GITATTRIBUTES_PATH,
  type GitattributesProblem,
  judgeGitattributes,
  writeGitattributes,
} from "./gitattributes.ts";
import { chooseConfigFile, describeSetting } from "./okf-block.ts";
import { readRepoFile } from "./repo-file.ts";
import { resolveBundleDirs } from "./repo-paths.ts";

/**
 * Say whether `.gitattributes` holds the current lines for the bundles in
 * `okf.bundles`, writing nothing.
 *
 * @returns whether it does.
 */
export function checkGitattributes(params: {
  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { output, repoRoot } = params;
  const files = readConfigFilesToWrite(repoRoot);

  if (!files.isOk) {
    output.error(files.reason);

    return false;
  }

  const config = readOkfConfig(files.value);

  if (!config.isOk) {
    output.error(config.reason);

    return false;
  }

  const configured = selectBundleDirs({
    config: config.config,
    cwd: repoRoot,
    options: { bundles: [] },
    repoRoot,
  });

  if (configured.length === 0) {
    output.error(
      `${GITATTRIBUTES_PATH} can't be checked, since ${describeSetting({ key: "bundles", source: chooseConfigFile({ files: files.value, source: config.config.source }) })} names no bundles; run okf init --bundle <dir> to set them.`
    );

    return false;
  }

  // Resolved as `okf init` resolves them, so both spell each bundle as git
  // does.
  const bundles = resolveBundleDirs({ bundleDirs: configured, repoRoot });

  if (!bundles.isOk) {
    output.error(bundles.reason);

    return false;
  }

  const read = readRepoFile({ filePath: GITATTRIBUTES_PATH, repoRoot });

  if (!read.isOk) {
    output.error(read.reason);

    return false;
  }

  const state = judgeGitattributes({
    bundleDirs: bundles.value,
    text: read.value,
  });

  if (state.kind === "current") {
    output.info(`${GITATTRIBUTES_PATH}'s okf lines are up to date.`);

    return true;
  }

  output.error(
    `${GITATTRIBUTES_PATH} ${describeLinesProblem({ state, text: read.value })}`
  );

  return false;
}

/**
 * Say whether the clone's git config turns the driver on, writing nothing.
 *
 * @returns whether every setting is current.
 */
export function checkSettings(params: {
  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /**
   * The settings to check, each with the clone's value.
   *
   * @example []
   */
  settings: readonly MergeSetting[];
}): boolean {
  const { output, settings } = params;
  let isCurrent = true;

  for (const { current, key, value } of settings) {
    if (current === value) {
      output.info(`This clone's ${key} is up to date.`);
    } else {
      isCurrent = false;

      output.error(
        current === undefined
          ? `This clone has no ${key}, so git can't run okf merge-driver; run okf init to set it.`
          : `This clone's ${key} is out of date; run okf init to set it.`
      );
    }
  }

  return isCurrent;
}

/**
 * Plan `.gitattributes` with the current lines for the bundles.
 *
 * @returns the text to write and whether the file is new, or `undefined`
 *   when it's already current.
 */
export function planGitattributes(params: {
  /**
   * The bundles' folders, from the repo root, with `/` separators.
   *
   * @example `["docs/decisions"]`
   */
  bundleDirs: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<
  | {
      /** Whether the file exists yet. @example true */
      isNew: boolean;

      /** The text to write. @example `"# okf:start\n…"` */
      text: string;
    }
  | undefined
> {
  const { bundleDirs, repoRoot } = params;
  const read = readRepoFile({ filePath: GITATTRIBUTES_PATH, repoRoot });

  if (!read.isOk) {
    return read;
  }

  const lines = writeGitattributes({ bundleDirs, text: read.value ?? "" });

  if (!lines.isOk) {
    return {
      isOk: false,
      reason: `${GITATTRIBUTES_PATH} ${lines.problem}, then run okf init again.`,
    };
  }

  return {
    isOk: true,
    value:
      lines.text === read.value
        ? undefined
        : { isNew: read.value === undefined, text: lines.text },
  };
}

/**
 * Set each git config setting the clone doesn't have yet.
 *
 * @returns `0` when every one is set or already current, else `1`.
 */
export function writeSettings(params: {
  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The settings to set, each with the clone's value.
   *
   * @example []
   */
  settings: readonly MergeSetting[];
}): ExitCode {
  const { output, repoRoot, settings } = params;

  for (const { current, key, value } of settings) {
    if (current === value) {
      output.info(`This clone's ${key} is up to date.`);
      continue;
    }

    const write = writeConfigValue({ key, repoRoot, value });

    if (!write.isOk) {
      output.error(write.reason);

      return EXIT_CODES.failure;
    }

    output.info(`Set ${key} in this clone's git config.`);
  }

  return EXIT_CODES.ok;
}

/**
 * Say what keeps `.gitattributes` from holding the current lines.
 *
 * @returns the problem, after the file's name.
 */
function describeLinesProblem(params: {
  /**
   * How the file stands.
   *
   * @example `{ kind: "stale" }`
   */
  state: GitattributesProblem;

  /**
   * The file's text, or `undefined` when it doesn't exist.
   *
   * @example `"*.png binary\n"`
   */
  text: string | undefined;
}): string {
  const { state, text } = params;

  if (state.kind === "refused") {
    return `${state.problem}.`;
  }

  if (text === undefined) {
    return "doesn't exist; run okf init to write it.";
  }

  return state.kind === "absent"
    ? "has no okf lines; run okf init to add them."
    : "has out-of-date okf lines; run okf init to refresh them.";
}
