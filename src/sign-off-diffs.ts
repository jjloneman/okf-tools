/*
 * What changed in each of several records since its signer last signed it off,
 * for `okf dashboard`: `readSignOffDiff` for them all, in a number of git
 * calls that doesn't grow with the records.
 *
 * - The histories, the committed versions and the diffs are each read in one
 *   call for every record. A history with a merge adds one `git log` for each
 *   record, and one for each move, as `file-commits.ts` says.
 *
 * - A record these can't answer for certain is read alone by
 *   `readSignOffDiff`, so its diff, or why it has none, is always the one
 *   `okf diff` gives.
 */

import { lstatSync } from "node:fs";
import path from "node:path";

import type { Timestamp } from "./frontmatter/types.ts";
import type { Outcome } from "./outcome.ts";

import { listFileCommitsTogether } from "./file-commits.ts";
import {
  diffFilesTogether,
  type FileVersion,
  type HeldFile,
  listChangesAt,
  type PathChange,
} from "./files-diff.ts";
import { readRecordSummary } from "./frontmatter/read.ts";
import { readTextsAt } from "./git-blobs.ts";
import { readWorkingTree } from "./git-renames.ts";
import { readPlainActor } from "./named-actor.ts";
import { type LineageCommit, readRecordLineages } from "./record-lineage.ts";
import { findSignOffCommit, type RecordPlace } from "./sign-off-commit.ts";
import { readSignOffDiff, type SignOffDiff } from "./sign-off-diff.ts";

/** A path git prints as it is, with nothing quoted or added after it. */
const PLAIN_PATH = /^[\w./@+-]+$/u;

/** The lines of a file's diff that name the path it's diffed from. */
const FROM_PATH_LINE = /^(?:diff --git |--- )/u;

/**
 * The bit of a file's mode, in octal, that lets its owner run it, the one git
 * reads to tell `100755` from `100644`.
 */
const OWNER_EXECUTE_BIT = 0o100;

/** A record, and whose sign-off to compare it with. */
export type SignedRecord = {
  /** Its path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** Its text on disk. @example "---…" */
  text: string;

  /** Who signed, as `<kind>:<name>`. @example "human:jjloneman" */
  verifiedBy: string;
};

/** A record with the sign-off it holds now. */
type DatedRecord = {
  /** When it was signed off. @example "2026-10-02T13:30:00Z" */
  signedAt: Timestamp;
} & SignedRecord;

/** A record, the commit that signed it off, and the version it holds. */
type FoundRecord = {
  /** The commit. @example `{ hash: "1a2b…", path: "kb/a.md", … }` */
  commit: LineageCommit;

  /**
   * The record there, or `undefined` when git didn't list it.
   *
   * @example `{ blob: "3b18…", mode: "100644" }`
   */
  from: HeldFile | undefined;

  /**
   * Its mode in the newest commit to change it, so in `HEAD`, or `undefined`
   * when git didn't list it.
   *
   * @example "100644"
   */
  headMode: string | undefined;

  /** The record's path now. @example "docs/decisions/a.md" */
  path: string;
};

/**
 * Find what changed in each record since its signer last signed it off, as
 * `readSignOffDiff` does for one.
 *
 * - Every record must be as `head`, the checked-out commit, holds it, in a
 *   clone with its whole history, as `okf dashboard` checks first.
 *
 * @returns each record's diff, or why git couldn't give it, by its path.
 */
export function readSignOffDiffs(params: {
  /** The checked-out commit, as a full hash. @example "9a8b7c6d…" */
  head: string;

  /**
   * The records, each once.
   *
   * @example `[{ filePath: "docs/decisions/a.md", text: "---…", … }]`
   */
  records: readonly SignedRecord[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Map<string, Outcome<SignOffDiff>> {
  const { records, repoRoot } = params;

  // One record takes no more calls alone.
  const together =
    records.length > 1 ? readTogether(params) : new Map<string, SignOffDiff>();

  return new Map(
    records.map((record) => {
      const diff = together.get(record.filePath);

      return [
        record.filePath,
        diff === undefined
          ? readSignOffDiff({ ...record, repoRoot })
          : { isOk: true, value: diff },
      ];
    })
  );
}

/**
 * Diff the records found, each from the commit that signed it off.
 *
 * - A moved record's diff names the path it had, as `git diff` from that path
 *   would. One whose old or new path git may quote is left out, and so is one
 *   whose mode there, in `HEAD` and on disk isn't the same, such as a record
 *   that became a link, since that `git diff` reads the disk's mode, whatever
 *   `core.fileMode` says, and names a mode or a link its own way.
 *
 * @returns each diff, by the record's path, or none when git can't give them.
 */
function diffFound(params: {
  /** The records. @example `[{ commit: { … }, from: { … }, path: "a.md" }]` */
  found: readonly FoundRecord[];

  /** The checked-out commit, as a full hash. @example "9a8b7c6d…" */
  head: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): [string, SignOffDiff][] {
  const { found, head, repoRoot } = params;
  const files = found.filter(
    (record): record is FileVersion & FoundRecord =>
      record.from !== undefined &&
      (record.commit.path === record.path ||
        ([record.commit.path, record.path].every((name) =>
          PLAIN_PATH.test(name)
        ) &&
          record.from.mode === record.headMode &&
          record.from.mode === readDiskMode(path.join(repoRoot, record.path))))
  );

  // With no path to keep to, git would diff every file.
  if (files.length === 0) {
    return [];
  }

  const diffs = diffFilesTogether({ files, head, repoRoot });

  if (!diffs.isOk) {
    return [];
  }

  return files.map(({ commit, path: filePath }) => {
    const { path: movedFrom, shortHash } = commit;
    const text = String(diffs.value.get(filePath));

    return [
      filePath,
      movedFrom === filePath
        ? { kind: "diff", shortHash, text }
        : {
            kind: "diff",
            movedFrom,
            shortHash,
            text: nameOldPath({ filePath, movedFrom, text }),
          },
    ];
  });
}

/**
 * Name the path a moved record had where its diff names what it's from: the
 * first path of its first line, and its `---` line.
 */
function nameOldPath(params: {
  /** The path it has now. @example "docs/decisions/a.md" */
  filePath: string;

  /** The path it had. @example "docs/decisions/old/a.md" */
  movedFrom: string;

  /** Its diff. @example "diff --git a/docs/decisions/a.md …" */
  text: string;
}): string {
  const { filePath, movedFrom, text } = params;
  const hunk = text.indexOf("\n@@");
  const header = text
    .slice(0, hunk)
    .split("\n")
    .map((line) =>
      FROM_PATH_LINE.test(line)
        ? line.replace(`a/${filePath}`, `a/${movedFrom}`)
        : line
    )
    .join("\n");

  return `${header}${text.slice(hunk)}`;
}

/**
 * Read every version some commits and their parents hold of their records, in
 * one `git diff-tree` and one `git cat-file --batch`.
 *
 * - `git cat-file` calls a version it can't read missing, as it does one a
 *   commit doesn't hold, so a missing one `git diff-tree` lists fails.
 */
function readCommitted(params: {
  /** The commits, with their paths. @example `[{ hash: "1a2b…", … }]` */
  commits: readonly LineageCommit[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<{
  /** What each commit did, by `<commit>:<path>`. @example `new Map()` */
  changes: Map<string, PathChange>;

  /** Read a version, as `findSignOffCommit` asks. @example `() => …` */
  readText: (place: RecordPlace) => Outcome<string | undefined>;
}> {
  const { commits, repoRoot } = params;
  const changes = listChangesAt({
    commits: [...new Set(commits.map(({ hash }) => hash))],
    paths: [
      ...new Set(commits.flatMap((commit) => [commit.parentPath, commit.path])),
    ],
    repoRoot,
  });

  if (!changes.isOk) {
    return changes;
  }

  const names = new Set<string>();
  const listed = new Set<string>();

  for (const { hash, parentPath, parents, path: filePath } of commits) {
    const inCommit = `${hash}:${filePath}`;
    const inParents = parents.map((parent) => `${parent}:${parentPath}`);

    for (const name of [inCommit, ...inParents]) {
      names.add(name);
    }

    if (changes.value.get(inCommit)?.after !== undefined) {
      listed.add(inCommit);
    }

    if (changes.value.get(`${hash}:${parentPath}`)?.isNew === false) {
      for (const name of inParents) {
        listed.add(name);
      }
    }
  }

  const texts = readTextsAt({ names: [...names], repoRoot });

  if (!texts.isOk) {
    return texts;
  }

  return {
    isOk: true,
    value: {
      changes: changes.value,
      readText: ({ at, ref }) => {
        const name = `${ref}:${at}`;
        const text = texts.value.get(name);

        return text === undefined && listed.has(name)
          ? { isOk: false, reason: `Couldn't read ${name}` }
          : { isOk: true, value: text };
      },
    },
  };
}

/**
 * The mode git would give a regular file on disk, whatever `core.fileMode`
 * says. A link gets one of these too, never its own mode, `120000`.
 *
 * @param file - The file, as an absolute path.
 */
function readDiskMode(file: string): string {
  return (lstatSync(file).mode & OWNER_EXECUTE_BIT) === 0 ? "100644" : "100755";
}

/**
 * List each record's commits across its moves, as `readSignOffDiff` does.
 *
 * @returns each record's commits, newest first, by its path, with no entry
 *   for one git can't give them for.
 */
function readLineages(params: {
  /** The checked-out commit, as a full hash. @example "9a8b7c6d…" */
  head: string;

  /** The records. @example `[{ filePath: "docs/decisions/a.md", … }]` */
  records: readonly SignedRecord[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Map<string, LineageCommit[]> {
  const { head, records, repoRoot } = params;
  const histories = listFileCommitsTogether({
    files: records.map(({ filePath }) => ({ after: undefined, filePath })),
    head,
    repoRoot,
  });

  return readRecordLineages({
    hasHead: true,
    readSinceHead: readWorkingTree.bind(undefined, repoRoot),
    records: histories.flatMap(({ commits, file: { filePath } }) =>
      commits.isOk
        ? [
            {
              changes: {
                commits: commits.value,
                isAdded: false,
                isDirty: false,
              },
              filePath,
            },
          ]
        : []
    ),
    repoRoot,
  }).lineages;
}

/**
 * Read what changed in each record that every record's one read answers for
 * certain.
 *
 * @returns each diff, by the record's path, with no entry for a record to
 *   read alone.
 */
function readTogether(params: {
  /** The checked-out commit, as a full hash. @example "9a8b7c6d…" */
  head: string;

  /** The records. @example `[{ filePath: "docs/decisions/a.md", … }]` */
  records: readonly SignedRecord[];

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Map<string, SignOffDiff> {
  const { head, records, repoRoot } = params;
  const dated = records.flatMap((record): DatedRecord[] => {
    const { filePath, text, verifiedBy } = record;
    const signedAt = readRecordSummary({
      readActor: readPlainActor,
      text,
      verifiedBy,
    })?.verifiedAt;

    // `git cat-file --batch` can't name a path with a line break.
    return signedAt === undefined || filePath.includes("\n")
      ? []
      : [{ ...record, signedAt }];
  });
  const lineages = readLineages({ head, records: dated, repoRoot });
  const committed = readCommitted({
    commits: [...lineages.values()].flat(),
    repoRoot,
  });

  if (!committed.isOk) {
    return new Map();
  }

  const { changes, readText } = committed.value;
  const diffs = new Map<string, SignOffDiff>();
  const found: FoundRecord[] = [];

  for (const { filePath, signedAt, text, verifiedBy } of dated) {
    const commits = lineages.get(filePath);

    if (commits === undefined) {
      continue;
    }

    const signed = findSignOffCommit({
      commits,
      isShallow: () => false,
      readText,
      signedAt,
      verifiedBy,
    });

    if (!signed.isOk) {
      continue;
    }

    const commit = signed.value;

    if (commit === undefined) {
      diffs.set(filePath, { kind: "noCommit", text });
    } else {
      found.push({
        commit,
        from: changes.get(`${commit.hash}:${commit.path}`)?.after,
        headMode: changes.get(`${String(commits[0]?.hash)}:${filePath}`)?.after
          ?.mode,
        path: filePath,
      });
    }
  }

  return new Map([...diffs, ...diffFound({ found, head, repoRoot })]);
}
