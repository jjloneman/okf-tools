/*
 * Reads the two files a repo's okf config can come from in a checkout, for
 * `readOkfBlock`.
 *
 * - `okf.config.json` is read as the GitHub sign-off reads it, so a local
 *   run and a GitHub one give one verdict: only a regular file, not a
 *   symlink, up to GitHub's 1-megabyte limit, in valid UTF-8.
 *
 * - `package.json` is read as okf-tools always has, following a symlink.
 */

import { isUtf8 } from "node:buffer";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";

import { OVER_LIMIT_REASON } from "./github-contents.ts";
import {
  CONFIG_FILE,
  type ConfigFile,
  type ConfigFiles,
  PACKAGE_JSON,
} from "./okf-block.ts";
import { describeError } from "./output.ts";
import { readRepoFile } from "./repo-file.ts";

/**
 * The most bytes GitHub's contents API sends for a file, so the most a config
 * file may hold for the GitHub sign-off to read it.
 */
export const GITHUB_CONTENTS_LIMIT: number = 1024 * 1024;

/** Read both config files at a checkout's root. */
export function readConfigFiles(repoRoot: string): ConfigFiles {
  return {
    configFile: readStrictFile(path.join(repoRoot, CONFIG_FILE)),
    packageJson: readManifest(path.join(repoRoot, PACKAGE_JSON)),
  };
}

/**
 * Read both config files at a checkout's root for `okf init`, which may
 * write one: `package.json` as an instruction file is read, refusing one
 * linked from outside the repo rather than writing through it.
 */
export function readConfigFilesToWrite(repoRoot: string): Outcome<ConfigFiles> {
  const packageJson = readRepoFile({ filePath: PACKAGE_JSON, repoRoot });

  return packageJson.isOk
    ? {
        isOk: true,
        value: {
          configFile: readStrictFile(path.join(repoRoot, CONFIG_FILE)),
          packageJson:
            packageJson.value === undefined
              ? { kind: "absent" }
              : { kind: "text", text: packageJson.value },
        },
      }
    : packageJson;
}

/** Whether an error is the one a missing path throws. */
function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

/** Read `package.json`, following a symlink, as okf-tools always has. */
function readManifest(filePath: string): ConfigFile {
  try {
    return { kind: "text", text: readFileSync(filePath, "utf8") };
  } catch (error) {
    return isMissing(error)
      ? { kind: "absent" }
      : {
          kind: "unreadable",
          reason: `can't be read: ${describeError(error)}`,
        };
  }
}

/** Read `okf.config.json` as the GitHub sign-off would. */
function readStrictFile(filePath: string): ConfigFile {
  let bytes: Buffer;

  try {
    const stats = lstatSync(filePath);

    if (stats.isSymbolicLink()) {
      return {
        kind: "unreadable",
        reason: "is a symlink, which okf-tools doesn't follow",
      };
    }

    if (!stats.isFile()) {
      return { kind: "unreadable", reason: "isn't a file" };
    }

    if (stats.size > GITHUB_CONTENTS_LIMIT) {
      return { kind: "unreadable", reason: OVER_LIMIT_REASON };
    }

    bytes = readFileSync(filePath);
  } catch (error) {
    return isMissing(error)
      ? { kind: "absent" }
      : {
          kind: "unreadable",
          reason: `can't be read: ${describeError(error)}`,
        };
  }

  return isUtf8(bytes)
    ? { kind: "text", text: bytes.toString("utf8") }
    : { kind: "unreadable", reason: "isn't valid UTF-8" };
}
