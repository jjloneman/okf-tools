/*
 * The git config that turns `okf merge-driver` on in a clone, which git
 * never reads from the repo, so `okf init` sets it in each clone it's run in.
 *
 * - The driver runs okf as the clone has it: the package's bin, or, in a
 *   repo that holds the source of the okf running now, as okf-tools does,
 *   that source through node, since its package isn't built on install.
 *
 * - git runs a merge driver from the top of the working tree, a linked
 *   worktree's included, so a path from the repo root works in each.
 *
 * - The driver first asks okf for its version, and when that fails, such as
 *   before an install or with no node on `PATH`, runs git's own text merge
 *   instead, so a record gets git's markers, never the current side alone.
 */

import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readConfigValue } from "./git.ts";

/** One git config setting the driver needs, and what the clone has now. */
export type MergeSetting = {
  /**
   * The clone's value now, from any scope, or `undefined` when unset.
   *
   * @example "pnpm exec okf merge-driver %O %A %B %P"
   */
  current: string | undefined;

  /**
   * The config key.
   *
   * @example "merge.okf.driver"
   */
  key: string;

  /**
   * The value `okf init` sets.
   *
   * @example "okf sign-off stamps"
   */
  value: string;
};

/** How git calls the driver, after the command that runs okf. */
export const MERGE_DRIVER_ARGUMENTS =
  "merge-driver --marker-size=%L --base-label=%S --ours-label=%X --theirs-label=%Y -- %O %A %B %P";

/** The driver's description, which git prints for it. */
export const MERGE_DRIVER_NAME = "okf sign-off stamps";

/** The `okf` entry beside this module: `okf-bin.ts` in source, `.js` built. */
export const OKF_BIN_PATH: string = fileURLToPath(
  new URL(
    `okf-bin${path.extname(fileURLToPath(import.meta.url))}`,
    import.meta.url
  )
);

/**
 * git's own three-way merge of the driver's files, markers and all, which the
 * driver runs when okf can't start.
 */
const FALLBACK_MERGE =
  "git merge-file --marker-size=%L -L %X -L %S -L %Y %A %O %B";

/** The package's bin from the repo root, which every package manager links. */
export const PACKAGE_BIN = "node_modules/.bin/okf";

/** A word the shell reads as itself, needing no quotes. */
const PLAIN_WORD = /^[\w./@+-]+$/u;

/**
 * Find the running `okf` entry's path from the repo root when it's the
 * repo's own source, as in okf-tools' own clone.
 *
 * - The entry is compared by its real path, as the disk spells it, since
 *   node keeps the case a path was typed in on a case-insensitive disk.
 *
 * @returns the entry, with `/` separators, or `undefined` when it's outside
 *   the repo or in `node_modules`, so okf runs as the package's bin.
 */
export function findSourceEntry(params: {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { binPath, repoRoot } = params;
  const relative = path.relative(
    realpathSync.native(repoRoot),
    readRealPath(binPath)
  );
  const parts = relative.split(path.sep);

  return path.isAbsolute(relative) ||
    parts[0] === ".." ||
    parts.includes("node_modules")
    ? undefined
    : parts.join("/");
}

/**
 * Plan the settings that turn the driver on, each with the clone's value.
 *
 * - The driver comes first, since git refuses to merge with a name set and
 *   no driver, so a failed write never leaves just the name.
 *
 * @returns `merge.okf.driver`, then `merge.okf.name`.
 */
export function planMergeSettings(params: {
  /**
   * The `okf` entry that's running, as an absolute path.
   *
   * @example "/repo/src/okf-bin.ts"
   */
  binPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): MergeSetting[] {
  const { repoRoot } = params;
  const command = readLauncher(params);
  const driver = `if ${command} --version >/dev/null 2>&1; then ${command} ${MERGE_DRIVER_ARGUMENTS}; else ${FALLBACK_MERGE}; fi`;

  return [
    { key: "merge.okf.driver", value: driver },
    { key: "merge.okf.name", value: MERGE_DRIVER_NAME },
  ].map((setting) => ({
    ...setting,
    current: readConfigValue({ key: setting.key, repoRoot }),
  }));
}

/**
 * Quote a word for a shell, `'` and all, unless it needs no quotes: the
 * shell git runs the driver through, or the one Claude Code runs a hook in.
 */
export function quoteForShell(word: string): string {
  if (PLAIN_WORD.test(word)) {
    return word;
  }

  return `'${word.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * The command that runs okf in the clone: `node <entry>` when the running
 * entry is the repo's own source, otherwise the package's bin.
 */
function readLauncher(params: {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const entry = findSourceEntry(params);

  return entry === undefined ? PACKAGE_BIN : `node ${quoteForShell(entry)}`;
}

/** A path as the disk spells it, or as given when it doesn't exist. */
function readRealPath(filePath: string): string {
  try {
    return realpathSync.native(filePath);
  } catch {
    return filePath;
  }
}
