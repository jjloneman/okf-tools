/*
 * `okf mv`'s writes, all or nothing: move the record, leave the stub when
 * one is asked for, then write every file, undoing each step when a later
 * one fails.
 */

import { lstatSync, renameSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";
import type { RecordEdit } from "./records.ts";

import { listIndexPaths } from "./git-paths.ts";
import { describeGitFailure, runGit } from "./git.ts";
import { describeError } from "./output.ts";
import {
  createRecordFile,
  removeRecordFile,
  writeRecords,
} from "./repo-write.ts";

/** The record's old path, and how git and the disk reach it. */
type StubPlace = {
  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** Whether git tracked the record there. @example true */
  isTracked: boolean;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
};

/**
 * Move the record, with `git mv` when git tracks it, leave the stub at its
 * old path, then write every file, undoing it all when a step fails.
 */
export function applyMove(params: {
  /**
   * Each file to write.
   *
   * @example `[{ filePath: "docs/decisions/b.md", … }]`
   */
  edits: readonly RecordEdit[];

  /** The record's path before the move. @example "docs/decisions/a.md" */
  from: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The stub to leave at `from`, or `undefined` to leave nothing.
   *
   * @example `"---\ntype: Decision\nstatus: deprecated\n…"`
   */
  stubText: string | undefined;

  /** Its path after the move. @example "docs/decisions/sub/a.md" */
  to: string;
}): Outcome<undefined> {
  const { edits, from, repoRoot, stubText, to } = params;
  const isTracked = listIndexPaths(repoRoot).includes(from);
  const place = { from, isTracked, repoRoot };
  const moved = moveFile({ isTracked, repoRoot, source: from, target: to });

  if (!moved.isOk) {
    return { isOk: false, reason: `${moved.reason}\nNothing was written.` };
  }

  const left =
    stubText === undefined ? moved : leaveStub({ ...place, text: stubText });
  const written = left.isOk ? writeRecords({ edits, repoRoot }) : left;

  if (written.isOk) {
    return written;
  }

  // A stub that couldn't be left is already gone, or named as left behind.
  const kept =
    stubText === undefined || !left.isOk ? undefined : removeStub(place);

  if (kept !== undefined) {
    return {
      isOk: false,
      reason: `${written.reason}\nCouldn't remove the stub at ${from}: ${kept}; it's left there, and the record at ${to}.`,
    };
  }

  const back = moveFile({ isTracked, repoRoot, source: to, target: from });

  return {
    isOk: false,
    reason: back.isOk
      ? `${written.reason}\nThe record is back at ${from}.`
      : `${written.reason}\n${back.reason}; it's left at ${to}.`,
  };
}

/**
 * Create the stub, and stage it when git tracked the record, so a commit of
 * the move holds the file its index names; one it can't stage is removed.
 */
function leaveStub(
  params: {
    /** The stub's text. @example `"---\ntype: Decision\n…"` */
    text: string;
  } & StubPlace
): Outcome<undefined> {
  const { from, isTracked, repoRoot, text } = params;
  const created = createRecordFile({ filePath: from, repoRoot, text });

  if (!created.isOk || !isTracked) {
    return created;
  }

  try {
    runGit({ args: ["add", "--", from], repoRoot });

    return created;
  } catch (error) {
    const unremoved = removeRecordFile({ filePath: from, repoRoot });

    return {
      isOk: false,
      reason: [
        `Couldn't stage the stub at ${from}: ${describeGitFailure(error)}`,
        ...(unremoved === undefined
          ? []
          : [`It's left behind, since removing it failed: ${unremoved}`]),
      ].join("\n"),
    };
  }
}

/**
 * Move a file, with `git mv` when git tracks it, else a plain rename, never
 * over a file that's there already, which a plain rename would replace.
 */
function moveFile(
  params: {
    /** Where it is, from the repo root. @example "docs/decisions/a.md" */
    source: string;

    /** Where it goes. @example "docs/decisions/sub/a.md" */
    target: string;
  } & Pick<StubPlace, "isTracked" | "repoRoot">
): Outcome<undefined> {
  const { isTracked, repoRoot, source, target } = params;
  const targetPath = path.join(repoRoot, target);

  try {
    if (isTracked) {
      runGit({ args: ["mv", "--", source, target], repoRoot });
    } else if (lstatSync(targetPath, { throwIfNoEntry: false }) === undefined) {
      renameSync(path.join(repoRoot, source), targetPath);
    } else {
      return {
        isOk: false,
        reason: `Couldn't move ${source} to ${target}: a file is there already`,
      };
    }

    return { isOk: true, value: undefined };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't move ${source} to ${target}: ${isTracked ? describeGitFailure(error) : describeError(error)}`,
    };
  }
}

/**
 * Take the stub back out, of git's index first when it was staged.
 *
 * - With `git rm --cached`, since a plain `git rm` also deletes the folder
 *   the move emptied, and the record couldn't move back into it.
 *
 * @returns why it couldn't be removed, or `undefined` once it's gone.
 */
function removeStub(params: StubPlace): string | undefined {
  const { from, isTracked, repoRoot } = params;

  try {
    if (isTracked) {
      runGit({ args: ["rm", "--cached", "--quiet", "--", from], repoRoot });
    }
  } catch (error) {
    return describeGitFailure(error);
  }

  return removeRecordFile({ filePath: from, repoRoot });
}
