/*
 * Writing records, always relative to the repo root: rewriting them in
 * place, all or nothing, and creating or removing a new one for `okf new`.
 */

import {
  closeSync,
  constants,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";
import type { RecordEdit } from "./records.ts";

import { describeError } from "./output.ts";
import {
  describeDotName,
  findLinkedPath,
  isDirectory,
  isRecordName,
  isUnderDotName,
  LINK_EXPLANATION,
  matchExcluded,
  toRepoPath,
} from "./repo-paths.ts";
import { readGitIndex, readRealName, spellForGit } from "./repo-spelling.ts";

/** How a new record is opened: created, never over a file or a symlink. */
const CREATE_FLAGS =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_EXCL |
  constants.O_NOFOLLOW;

/**
 * How a record is opened for writing: never through a symlink at its own
 * name, so one swapped in after the re-read fails the write instead.
 */
const WRITE_FLAGS =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_TRUNC |
  constants.O_NOFOLLOW;

/**
 * Write a new record's text at a path from the repo root, failing when
 * anything is there already, a symlink included.
 *
 * - A file it created but couldn't fill is removed again, so a failed write
 *   leaves nothing behind.
 */
export function createRecordFile(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The new record's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): Outcome<undefined> {
  const { filePath, repoRoot, text } = params;
  let descriptor: number;

  try {
    descriptor = openSync(path.join(repoRoot, filePath), CREATE_FLAGS);
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't write ${filePath}: ${describeError(error)}`,
    };
  }

  try {
    writeFileSync(descriptor, text);

    return { isOk: true, value: undefined };
  } catch (error) {
    const unremoved = removeRecordFile({ filePath, repoRoot });

    return {
      isOk: false,
      reason: [
        `Couldn't write ${filePath}: ${describeError(error)}`,
        unremoved === undefined
          ? "No files changed."
          : `It's left behind, since removing it failed: ${unremoved}`,
      ].join("\n"),
    };
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Remove a record this run created, when a later write failed.
 *
 * @returns why it couldn't be removed, or `undefined` once it's gone.
 */
export function removeRecordFile(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const { filePath, repoRoot } = params;

  try {
    rmSync(path.join(repoRoot, filePath));

    return undefined;
  } catch (error) {
    return describeError(error);
  }
}

/**
 * Turn a new record's path from the command line into a path from the repo
 * root.
 *
 * - It must be named like a record, an `.md` at any depth inside a bundle
 *   other than `index.md` and `log.md`, not under a name starting with `.`,
 *   and not be a path `excludeGlobs` matches.
 *
 * - Nothing may be at the path yet, not even a broken symlink, and its folder
 *   must already exist at its own path, not through a symlink, since git
 *   commits the link, not the file it points to.
 *
 * - The folder is spelled as git will match it (see `spellForGit`); the file
 *   name is kept as typed.
 */
export function resolveNewRecordPath(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The folder relative paths are resolved from. @example "/repo/docs" */
  cwd: string;

  /**
   * The globs, from the repo root, of the files to leave out.
   *
   * @example ["docs/decisions/drafts/**"]
   */
  excludeGlobs: readonly string[];

  /**
   * The new record's path as typed, relative to `cwd`.
   *
   * @example "decisions/b.md"
   */
  recordPath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<string> {
  const { bundleDirs, cwd, excludeGlobs, recordPath, repoRoot } = params;
  const absolutePath = path.resolve(cwd, recordPath);
  const typedPath = toRepoPath({ absolutePath, repoRoot });
  const typedFolder =
    typedPath === undefined ? undefined : path.posix.dirname(typedPath);
  const isFolderOwn =
    typedFolder !== undefined &&
    isDirectory(path.dirname(absolutePath)) &&
    findLinkedPath({ filePath: typedFolder, repoRoot }) === undefined;

  // The folder as git spells it, before any check, so a folder typed in
  // another case is judged, excluded, and indexed as its neighbors are.
  const filePath =
    typedPath !== undefined && typedFolder !== undefined && isFolderOwn
      ? path.posix.join(
          spellForGit({
            filePath: typedFolder,
            index: readGitIndex(repoRoot),
            readName: (givenPath) =>
              readRealName({ filePath: givenPath, repoRoot }),
            repoRoot,
          }),
          path.posix.basename(typedPath)
        )
      : typedPath;

  if (filePath === undefined || !isRecordName({ bundleDirs, filePath })) {
    return {
      isOk: false,
      reason:
        filePath !== undefined && isUnderDotName({ bundleDirs, filePath })
          ? describeDotName(recordPath)
          : `${recordPath} isn't a record path in ${bundleDirs.join(", ")}.`,
    };
  }

  if (matchExcluded(excludeGlobs)(filePath)) {
    return {
      isOk: false,
      reason: `${recordPath} is excluded by \`exclude\` in the okf config.`,
    };
  }

  if (doesPathExist(absolutePath)) {
    return { isOk: false, reason: `${recordPath} already exists.` };
  }

  const folder = path.posix.dirname(filePath);

  if (!isDirectory(path.dirname(absolutePath))) {
    return {
      isOk: false,
      reason: `No folder at ${folder}; make it before writing a record there.`,
    };
  }

  return isFolderOwn
    ? { isOk: true, value: filePath }
    : {
        isOk: false,
        reason: `The folder ${folder} is a symlink, or inside one, to ${realpathSync(path.dirname(absolutePath))}. ${LINK_EXPLANATION}`,
      };
}

/**
 * Write each record's new text to disk, all or nothing.
 *
 * - When a write fails partway, the records already written get their
 *   original text back, so no record is left half-verified. That text was
 *   read as strict UTF-8, so it re-encodes to the original bytes.
 *
 * - A record that has become a symlink since it was read fails its write,
 *   rather than edit the file the link points to.
 *
 * - That rollback is best effort, and covers the record whose write failed
 *   too, since a failed write can leave it truncated: a record it can't
 *   restore is named, so the person knows which are left changed.
 */
export function writeRecords(params: {
  /**
   * The records' edits, each with its original and new text.
   *
   * @example `[{ filePath: "docs/decisions/a.md", … }]`
   */
  edits: readonly RecordEdit[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<undefined> {
  const { edits, repoRoot } = params;
  const written: RecordEdit[] = [];

  for (const edit of edits) {
    try {
      writeRecordFile({
        filePath: path.join(repoRoot, edit.filePath),
        text: edit.text,
      });
    } catch (error) {
      const unrestored = restoreRecords({
        edits: [...written, edit],
        repoRoot,
      });

      return {
        isOk: false,
        reason: [
          `Couldn't write ${edit.filePath}: ${describeError(error)}`,
          unrestored.length === 0
            ? "No files changed."
            : `These are left changed, since restoring them failed:\n${unrestored.join("\n")}`,
        ].join("\n"),
      };
    }

    written.push(edit);
  }

  return { isOk: true, value: undefined };
}

/** Whether anything is at a path, a broken symlink included. */
function doesPathExist(absolutePath: string): boolean {
  try {
    lstatSync(absolutePath);

    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a record needs no restoring: it's a symlink, which no write went
 * through, or it can be read and holds the given text.
 */
function holdsText(params: {
  /**
   * The record's path, as an absolute path.
   *
   * @example "/repo/docs/decisions/a.md"
   */
  filePath: string;

  /**
   * The record's text before it was edited.
   *
   * @example `"---\ntype: Decision\n---\n"`
   */
  originalText: string;
}): boolean {
  const { filePath, originalText } = params;

  try {
    return (
      lstatSync(filePath).isSymbolicLink() ||
      readFileSync(filePath, "utf8") === originalText
    );
  } catch {
    return false;
  }
}

/**
 * Write each record's original text back, unless it already holds it.
 *
 * - A record already holding its original text is left alone, so one whose
 *   write was refused before it opened isn't reported as unrestored; so is
 *   a symlink, whose write `O_NOFOLLOW` refused.
 *
 * @returns why each record that couldn't be restored wasn't, naming it.
 */
function restoreRecords(params: {
  /**
   * The records' edits, each with its original and new text.
   *
   * @example `[{ filePath: "docs/decisions/a.md", … }]`
   */
  edits: readonly RecordEdit[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string[] {
  const { edits, repoRoot } = params;
  const unrestored: string[] = [];

  for (const { filePath, originalText } of edits) {
    if (holdsText({ filePath: path.join(repoRoot, filePath), originalText })) {
      continue;
    }

    try {
      writeRecordFile({
        filePath: path.join(repoRoot, filePath),
        text: originalText,
      });
    } catch (error) {
      unrestored.push(`${filePath}: ${describeError(error)}`);
    }
  }

  return unrestored;
}

/**
 * Write a record's text in place, refusing a symlink at its name, which
 * fails with `ELOOP` rather than edit the file the link points to.
 */
function writeRecordFile(params: {
  /** The record's path, as an absolute path. @example "/repo/docs/a.md" */
  filePath: string;

  /** The text to write. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): void {
  const { filePath, text } = params;
  const descriptor = openSync(filePath, WRITE_FLAGS);

  try {
    writeFileSync(descriptor, text);
  } finally {
    closeSync(descriptor);
  }
}
