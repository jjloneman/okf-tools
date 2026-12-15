/*
 * The half of `okf init` that leaves parts out: which parts a run skips, and
 * the lines that say so.
 *
 * - A copy of a skipped part that's still in the repo is named, never
 *   deleted, and never fails `--check`, since the repo may keep it on purpose.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { InitOptions } from "./options/init.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { findBlock, findMarkedBlock } from "./agent-block.ts";
import { readSkippedParts } from "./config.ts";
import {
  GITATTRIBUTES_END,
  GITATTRIBUTES_PATH,
  GITATTRIBUTES_START,
} from "./gitattributes.ts";
import { AGENTS_PATH, INIT_PARTS, type InitPartName } from "./init-parts.ts";
import { readRepoFile } from "./repo-file.ts";
import { judgeSkill, skillFilePath, SKILLS } from "./skills.ts";

/** A file that may still hold a skipped part, and how to tell. */
type Leftover = {
  /** The file, from the repo root. @example "AGENTS.md" */
  filePath: string;

  /** Whether the file's text holds it. @example `(text) => text !== ""` */
  isHeld: (text: string) => boolean;

  /** What the file holds, in a message. @example "okf block" */
  noun: string;
};

/** The files each part writes, with how to find what `okf init` wrote. */
const LEFTOVERS: Readonly<Record<InitPartName, readonly Leftover[]>> = {
  "agent-block": [
    {
      filePath: AGENTS_PATH,
      isHeld: (text) => findBlock(text).kind !== "absent",
      noun: "okf block",
    },
  ],
  "merge-driver": [
    {
      filePath: GITATTRIBUTES_PATH,
      isHeld: (text) =>
        findMarkedBlock({
          endMarker: GITATTRIBUTES_END,
          startMarker: GITATTRIBUTES_START,
          text,
        }).kind !== "absent",
      noun: "okf lines",
    },
  ],
  skills: SKILLS.map((skill) => ({
    filePath: skillFilePath(skill.name),
    isHeld: (installed) => judgeSkill({ installed, skill }) !== "foreign",
    noun: "okf skill",
  })),
};

/**
 * Read the parts a run leaves out: `--skip`'s, or else `okf.skip`'s.
 *
 * - `package.json` is read as `planConfig` reads it, refusing one linked from
 *   outside the repo, but not under `--git-config-only`, which writes no
 *   file, so a link never stops an install.
 */
export function readRunSkips(params: {
  /** The parsed `okf init` flags. @example `{ skippedParts: [], … }` */
  options: Pick<InitOptions, "gitConfig" | "skippedParts">;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<readonly InitPartName[]> {
  const { options, repoRoot } = params;

  if (options.skippedParts.length > 0) {
    return { isOk: true, value: options.skippedParts };
  }

  if (options.gitConfig === "only") {
    const packageJsonPath = path.join(repoRoot, "package.json");

    return readSkippedParts(
      existsSync(packageJsonPath)
        ? readFileSync(packageJsonPath, "utf8")
        : undefined
    );
  }

  const read = readRepoFile({ filePath: "package.json", repoRoot });

  return read.isOk ? readSkippedParts(read.value) : read;
}

/**
 * Print one line naming the parts a run skips, then one for each file that
 * still holds a skipped part, or nothing when none is skipped.
 */
export function reportSkipped(params: {
  /** Where the run prints its lines. @example createOutput("okf") */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The parts the run leaves out. @example ["skills"] */
  skippedParts: readonly InitPartName[];
}): void {
  const { output, repoRoot, skippedParts } = params;
  const skipped = INIT_PARTS.filter(({ name }) => skippedParts.includes(name));

  if (skipped.length === 0) {
    return;
  }

  const list = skipped.map(({ name, where }) => `${name} (${where})`);

  output.info(`Skipped, as \`okf.skip\` says: ${list.join(", ")}.`);

  for (const { name } of skipped) {
    for (const { filePath, isHeld, noun } of LEFTOVERS[name]) {
      const text = readIfAble({ filePath, repoRoot });

      if (text !== undefined && isHeld(text)) {
        output.info(
          `${filePath} still holds the ${noun}, which okf init no longer refreshes; delete the ${noun}, or take ${name} out of \`okf.skip\`.`
        );
      }
    }
  }
}

/**
 * Read a file a skipped part would be in, or `undefined` when there's none or
 * it can't be read, since nothing writes it.
 */
function readIfAble(params: {
  /** The file, from the repo root. @example "AGENTS.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  try {
    const read = readRepoFile(params);

    return read.isOk ? read.value : undefined;
  } catch {
    return undefined;
  }
}
