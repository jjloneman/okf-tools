/*
 * The CLI's file-system work on records, always relative to the repo root:
 * loading candidates, listing the changed records, and reading a record's
 * text.
 *
 * - Resolving bundles and paths is in `repo-paths.ts`, spelling a path as
 *   git's index does in `repo-spelling.ts`, and writing records in
 *   `repo-write.ts`.
 */
import { isUtf8 } from "node:buffer";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { RecordState, RecordTimes } from "./frontmatter/read.ts";
import type { ChangedPaths } from "./git-paths.ts";
import type { Outcome } from "./outcome.ts";
import type { Candidate } from "./records.ts";

import {
  findFrontmatterProblem,
  getRecordState,
  isGeneratedAhead,
  isVerifiedAhead,
  readRecordSummary,
} from "./frontmatter/read.ts";
import { findSignOffProblem } from "./frontmatter/sign-off.ts";
import { listChangedPaths, listIgnoredFolders } from "./git-paths.ts";
import { toPathKey } from "./git.ts";
import { describeError } from "./output.ts";
import {
  findLinkedPath,
  isFile,
  isRecordName,
  LINK_EXPLANATION,
  matchExcluded,
  orderRecordPaths,
} from "./repo-paths.ts";
import {
  readDiskSpelling,
  readGitIndex,
  spellListedPath,
} from "./repo-spelling.ts";

/** A path read as a record: the record, or why it isn't one. */
export type LoadedRecord =
  | {
      /**
       * The record, judged against the signer's sign-off.
       *
       * @example `{ filePath: "docs/decisions/a.md", state: "changed", … }`
       */
      candidate: Candidate;

      /**
       * What the path turned out to be; a record here.
       *
       * @example "record"
       */
      kind: "record";
    }
  | {
      /**
       * What the path turned out to be: a file whose frontmatter block is a
       * near miss, isn't valid YAML, or can't be signed off as it stands, one
       * reached through a symlink, one with no frontmatter block, or one that
       * can't be read.
       *
       * @example "unreadable"
       */
      kind: "invalid" | "linked" | "notRecord" | "unreadable";

      /**
       * Why it isn't a record, naming the path.
       *
       * @example "docs/decisions/a.md can't be read: EACCES: permission denied"
       */
      reason: string;
    };

/** The records read from a set of paths, and the ones left out. */
export type LoadedRecords = {
  /**
   * The records, in the order their paths were given.
   *
   * @example `[{ filePath: "docs/decisions/a.md", state: "unverified", … }]`
   */
  candidates: Candidate[];

  /**
   * The records left out because they can't be read, have a near-miss
   * frontmatter block, aren't valid YAML, have a layout the edits refuse, or
   * were generated ahead of the clock.
   *
   * @example `[{ filePath: "docs/decisions/b.md", reason: "…" }]`
   */
  skipped: SkippedRecord[];
};

/** A record left out of the list, and why. */
export type SkippedRecord = {
  /**
   * The record's path from the repo root.
   *
   * @example "docs/decisions/b.md"
   */
  filePath: string;

  /**
   * Why it was left out, naming the path.
   *
   * @example "docs/decisions/b.md can't be read: EACCES: permission denied"
   */
  reason: string;
};

/**
 * Whether a record's bytes on disk are still the text it was listed with.
 *
 * - Bytes are compared, since `readRecordText` decodes only valid UTF-8,
 *   which re-encodes exactly: a record saved since in another encoding
 *   differs.
 *
 * - A record replaced since by a symlink differs too, even to the same
 *   bytes, since the write would go through it.
 *
 * - A record that can't be read any more, such as one deleted since,
 *   throws, for `applyVerification` to report.
 */
export function isRecordUnchanged(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The text the record should still hold.
   *
   * @example `"---\ntype: Decision\n---\n"`
   */
  text: string;
}): boolean {
  const { filePath, repoRoot, text } = params;

  return (
    findLinkedPath({ filePath, repoRoot }) === undefined &&
    readFileSync(path.join(repoRoot, filePath)).equals(Buffer.from(text))
  );
}

/**
 * List the changed files under the bundles, from the branch diff and the
 * working tree, each spelled as git's index spells it (see `spellForGit`).
 *
 * - `git status` matches a pathspec byte for byte, and prints a file it
 *   doesn't track as the disk spells it, so each bundle is also asked for as
 *   the disk spells it, which differs only after a rename of a folder in
 *   case or Unicode form that git wasn't told about.
 *
 * - Fails when a bundle can't be listed any more, since then its disk spelling
 *   is unknown.
 */
export function listBundleChanges(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<ChangedPaths> {
  const { bundleDirs, repoRoot } = params;
  const pathspecs = new Set(bundleDirs);

  for (const bundleDir of bundleDirs) {
    try {
      pathspecs.add(readDiskSpelling({ filePath: bundleDir, repoRoot }));
    } catch (error) {
      return {
        isOk: false,
        reason: `${bundleDir} can't be listed: ${describeError(error)}`,
      };
    }
  }

  const changes = listChangedPaths({ bundleDirs: [...pathspecs], repoRoot });

  if (!changes.isOk) {
    return changes;
  }

  const index = readGitIndex(repoRoot);

  // Name by name, so a record in a folder renamed only in case matches the
  // path `loadCandidates` and `resolveRecordPaths` give it.
  const spell = (filePath: string): string =>
    spellListedPath({ filePath, index, repoRoot });

  return {
    isOk: true,
    value: {
      ...changes.value,
      paths: new Set([...changes.value.paths].map(spell)),
      statusPaths: new Set(
        [...changes.value.statusPaths].map((key) => toPathKey(spell(key)))
      ),
    },
  };
}

/**
 * Read a record from disk, judged against `verifiedBy`'s sign-off.
 *
 * - A sign-off whose `verified.at` is ahead of the clock counts as `changed`,
 *   so the record is offered again and a fresh sign-off renews it.
 *
 * - `isReadOnly` reads it for a report, which never edits it: a layout the
 *   edits refuse, and a `generated.at` ahead of the clock, don't refuse it.
 *
 * @returns the candidate, or why it isn't one: it can't be read, it's
 * reached through a symlink, its frontmatter block is a near miss, such as
 * one with no closing fence, its frontmatter isn't valid YAML or is in a
 * layout the edits refuse, its `generated.at` is ahead of the clock, or it
 * has no frontmatter.
 */
export function loadCandidate(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * Whether to load the records for a report, skipping the refusals an edit
   * would need.
   *
   * @example true
   */
  isReadOnly?: boolean | undefined;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The actor each state is read for. @example "human:jjloneman" */
  verifiedBy: string;
}): LoadedRecord {
  const { filePath, isReadOnly = false, repoRoot, verifiedBy } = params;
  let text: string;

  try {
    const realPath = findLinkedPath({ filePath, repoRoot });

    if (realPath !== undefined) {
      return {
        kind: "linked",
        reason: `${filePath} is a symlink, or inside one, to ${realPath}. ${LINK_EXPLANATION}`,
      };
    }

    text = readRecordText({ filePath, repoRoot });
  } catch (error) {
    return {
      kind: "unreadable",
      reason: `${filePath} can't be read: ${describeError(error)}`,
    };
  }

  const problem = findFrontmatterProblem(text);

  if (problem !== undefined) {
    return { kind: "invalid", reason: `${filePath}: ${problem}` };
  }

  const summary = readRecordSummary({ text, verifiedBy });

  if (summary === undefined) {
    return {
      kind: "notRecord",
      reason: `${filePath} has no frontmatter block.`,
    };
  }

  const candidate: Candidate = {
    filePath,
    state: readListedState(summary),
    summary,
    text,
  };

  // A report only reads the record, so what would stop an edit doesn't
  // matter to it.
  if (isReadOnly) {
    return { candidate, kind: "record" };
  }

  // A layout the sign-off refuses is reported now, since choosing it would
  // stop the records chosen with it from being written too.
  const editProblem = findSignOffProblem({ text, verifiedBy });

  if (editProblem !== undefined) {
    return { kind: "invalid", reason: `${filePath}: ${editProblem}` };
  }

  // No sign-off made now can follow a generation time still to come, and an
  // older one would hide the regeneration, so its time zone is fixed first.
  return isGeneratedAhead(summary)
    ? {
        kind: "invalid",
        reason: `${filePath}: generated.at is ahead of the clock; fix its time zone`,
      }
    : { candidate, kind: "record" };
}

/**
 * Read every record in the bundles, at any depth, in the order
 * `orderRecordPaths` gives.
 *
 * - Only files count: `index.md` and `log.md` at any level, a folder named
 *   `*.md`, files without frontmatter, and anything `excludeGlobs` matches
 *   aren't records, so they're left out.
 *
 * - An excluded folder isn't read at all, and neither is a symlink to one,
 *   which can't hold a record git commits.
 *
 * - Neither is a folder git ignores, such as `node_modules`, or an untracked
 *   one holding only ignored files, nor `.git` or a folder holding one, a submodule or another clone, whose files this repo
 *   can't commit; a file git ignores is still read, as a named one is.
 *
 * - A record that can't be read, is reached through a symlink, has a
 *   near-miss frontmatter block, isn't valid YAML, has a layout the edits
 *   refuse, or was generated ahead of the clock is left out too, but
 *   reported, so the caller can say so rather than skip it unseen.
 *
 * - A bundle, or a folder in one, that can't be listed fails the whole load,
 *   naming the bundle, since its records can't even be counted as skipped.
 *
 * - `isReadOnly` loads them for a report, as `loadCandidate` says.
 */
export function loadCandidates(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * The globs, from the repo root, of the files to leave out.
   *
   * @example ["docs/decisions/drafts/**"]
   */
  excludeGlobs: readonly string[];

  /**
   * Whether to load the records for a report, skipping the refusals an edit
   * would need.
   *
   * @example true
   */
  isReadOnly?: boolean | undefined;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The actor each state is read for. @example "human:jjloneman" */
  verifiedBy: string;
}): Outcome<LoadedRecords> {
  const { bundleDirs, excludeGlobs, repoRoot } = params;
  const isExcluded = matchExcluded(excludeGlobs);
  const filePaths: string[] = [];
  const index = readGitIndex(repoRoot);

  for (const bundleDir of bundleDirs) {
    const ignored = listIgnoredFolders({ bundleDir, repoRoot });

    if (!ignored.isOk) {
      return ignored;
    }

    const ignoredFolders = ignored.value;

    try {
      const listedPaths = listFiles({
        folder: bundleDir,
        isExcluded,
        isSkipped: (folder) =>
          ignoredFolders.has(toPathKey(folder)) ||
          existsSync(path.join(repoRoot, folder, ".git")),
        repoRoot,
      });

      // As git's index spells them, so a record renamed only in case matches
      // the name git prints.
      filePaths.push(
        ...listedPaths.map((filePath) =>
          spellListedPath({ filePath, index, repoRoot })
        )
      );
    } catch (error) {
      return {
        isOk: false,
        reason: `${bundleDir} can't be listed: ${describeError(error)}`,
      };
    }
  }

  return {
    isOk: true,
    value: loadCandidatesAt({
      ...params,
      filePaths: orderRecordPaths({ bundleDirs, filePaths }),
    }),
  };
}

/**
 * Read the records among the given paths, in the given order.
 *
 * - Keeps only `.md` files at any depth inside a bundle, other than
 *   `index.md`, `log.md`, and what `excludeGlobs` matches, that have a
 *   frontmatter block; anything else is skipped.
 *
 * - A record that can't be read, is reached through a symlink, has a
 *   near-miss frontmatter block, isn't valid YAML, has a layout the edits
 *   refuse, or was generated ahead of the clock is reported in `skipped`
 *   instead; under `isReadOnly`, only the first four are.
 */
export function loadCandidatesAt(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /**
   * The globs, from the repo root, of the files to leave out.
   *
   * @example ["docs/decisions/drafts/**"]
   */
  excludeGlobs: readonly string[];

  /** The records' paths from the repo root. @example ["docs/decisions/a.md"] */
  filePaths: readonly string[];

  /**
   * Whether to load the records for a report, skipping the refusals an edit
   * would need.
   *
   * @example true
   */
  isReadOnly?: boolean | undefined;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The actor each state is read for. @example "human:jjloneman" */
  verifiedBy: string;
}): LoadedRecords {
  const {
    bundleDirs,
    excludeGlobs,
    filePaths,
    isReadOnly,
    repoRoot,
    verifiedBy,
  } = params;
  const isExcluded = matchExcluded(excludeGlobs);
  const loaded: LoadedRecords = { candidates: [], skipped: [] };

  for (const filePath of filePaths) {
    if (!isRecordPath({ bundleDirs, filePath, isExcluded, repoRoot })) {
      continue;
    }

    const record = loadCandidate({
      filePath,
      isReadOnly,
      repoRoot,
      verifiedBy,
    });

    if (record.kind === "record") {
      loaded.candidates.push(record.candidate);
    } else if (record.kind !== "notRecord") {
      loaded.skipped.push({ filePath, reason: record.reason });
    }
  }

  return loaded;
}

/**
 * Read a record's text as it is on disk now.
 *
 * - Throws when the file can't be read, or when it isn't valid UTF-8, which
 *   the OKF spec requires: a lossy decode would write replacement characters
 *   over the bytes it couldn't read.
 *
 * - Node keeps a byte order mark when decoding, so the text re-encodes to
 *   exactly the bytes read.
 */
export function readRecordText(params: {
  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string {
  const { filePath, repoRoot } = params;
  const bytes = readFileSync(path.join(repoRoot, filePath));

  if (!isUtf8(bytes)) {
    throw new Error("it isn't valid UTF-8.");
  }

  return bytes.toString("utf8");
}

/**
 * Whether a path from the repo root names a record, isn't excluded, and is a
 * file on disk.
 */
function isRecordPath(params: {
  /** The bundles' folders, from the repo root. @example ["docs/decisions"] */
  bundleDirs: readonly string[];

  /** The record's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * Whether a path from the repo root is left out by `excludeGlobs`.
   *
   * @example `(filePath) => filePath.endsWith("draft.md")`
   */
  isExcluded: (filePath: string) => boolean;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): boolean {
  const { filePath, isExcluded, repoRoot } = params;

  return (
    isRecordName(params) &&
    !isExcluded(filePath) &&
    isFile(path.join(repoRoot, filePath))
  );
}

/**
 * List the files in a folder from the repo root, at any depth, with `/`
 * separators, leaving out what `isExcluded` matches, `.git`, and the
 * subfolders `isSkipped` names.
 *
 * - A symlink is listed as a file, never followed, so a link to a folder
 *   can't loop or leave the bundle; `loadCandidate` refuses one that reaches
 *   a record.
 *
 * - Throws when a folder can't be listed.
 */
function listFiles(params: {
  /** The folder to list, from the repo root. @example "docs/decisions" */
  folder: string;

  /**
   * Whether a path from the repo root is left out by `excludeGlobs`.
   *
   * @example `(filePath) => filePath.endsWith("draft.md")`
   */
  isExcluded: (filePath: string) => boolean;

  /**
   * Whether a folder from the repo root is skipped, with everything in it.
   *
   * @example `(folder) => folder === "docs/decisions/sub"`
   */
  isSkipped: (folder: string) => boolean;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string[] {
  const { folder, isExcluded, isSkipped, repoRoot } = params;

  return readdirSync(path.join(repoRoot, folder), { withFileTypes: true })
    .filter((entry) => entry.name !== ".git")
    .map((entry) => ({ entry, filePath: path.posix.join(folder, entry.name) }))
    .filter(({ filePath }) => !isExcluded(filePath))
    .flatMap(({ entry, filePath }) => {
      if (!entry.isDirectory()) {
        return [filePath];
      }

      return isSkipped(filePath)
        ? []
        : listFiles({ ...params, folder: filePath });
    });
}

/**
 * Judge a listed record's state, reading the clock as `getRecordState` never
 * does.
 *
 * - A sign-off still to come would hide every regeneration until the clock
 *   passed it, so it counts as `changed`, whatever the generation time.
 */
function readListedState(summary: RecordTimes): RecordState {
  return isVerifiedAhead(summary) ? "changed" : getRecordState(summary);
}
