/*
 * The history `okf check` reads for the source rules: each cited path's
 * changes, the commits that re-stamped or signed off each record, and which
 * commits to its sources aren't in the history of those.
 *
 * - Each path a record's `sources` cite in the repo has its history read
 *   once, with the record's own.
 *
 * - The record's frontmatter at each of its commits and their parents is
 *   read in one `git cat-file --batch`, to tell its re-stamps and sign-offs
 *   apart from its other commits.
 */
import { DateTime } from "luxon";

import type { CheckedFile, FileChange, UnseenCommits } from "./check-engine.ts";
import type { PathChanges, PathCommit } from "./git.ts";
import type { Outcome } from "./outcome.ts";

import {
  listPathChanges,
  listPathChangesTogether,
  listUnreachedCommits,
  readTextsAt,
} from "./git.ts";
import { readStamp } from "./source-rules.ts";

/** A file `okf check` read, with the paths in the repo its `sources` cite. */
export type CitingFile = {
  /** The file, as read. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The paths it cites, from the repo root. @example `["src/a.ts"]` */
  paths: readonly string[];
};

/**
 * Read the history the source rules judge each file that cites a path by:
 * each path's changes into `history`, and each record's unseen commits into
 * `unseen`.
 *
 * @returns why git couldn't read a path's history, or say which commits
 *   re-stamped or signed off a record, or which are in its history, one line
 *   each.
 */
export function readSourceHistory(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;

  /**
   * Where each path's changes go, by path from the repo root.
   *
   * @example `new Map()`
   */
  history: Map<string, readonly FileChange[]>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * Where each record's unseen commits go, by its path from the repo root.
   *
   * @example `new Map()`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, hasHead, history, repoRoot, unseen } = params;
  const commits = new Map<string, readonly PathCommit[]>();
  const { failures, order } = readHistory({
    commits,
    filePaths: cited.flatMap(({ file, paths }) =>
      paths.length === 0 ? [] : [file.filePath, ...paths]
    ),
    hasHead,
    history,
    repoRoot,
  });
  const stamped = listStampCommits({ cited, commits, repoRoot });
  const unseenFailures = listUnseenCommits({
    cited,
    order,
    repoRoot,
    stamps: stamped.stamps,
    uncommittedStamps: stamped.uncommittedStamps,
    unseen,
  });

  return [...failures.values(), ...stamped.failures, ...unseenFailures];
}

/**
 * Say whether a version of a record re-stamped or signed it off: its
 * `generated` and `verified` can be read, and differ from those of every
 * version it follows that held the record, each of which can be read too.
 */
function isRestamp(params: {
  /**
   * The text of each version it follows, a commit's parents or the working
   * tree's `HEAD`, or `undefined` for one that didn't hold the record.
   *
   * @example `["---\ngenerated: …\n---\n"]`
   */
  parentTexts: readonly (string | undefined)[];

  /** Its stamp, by `readStamp`. @example `'[{"at":"…","by":"…"},null]'` */
  stamp: string | undefined;
}): boolean {
  const { parentTexts, stamp } = params;

  return (
    stamp !== undefined &&
    parentTexts.every((text) => {
      const parentStamp = readStamp(text);

      return (
        text === undefined ||
        (parentStamp !== undefined && parentStamp !== stamp)
      );
    })
  );
}

/**
 * List, for each record that cites a path, the commits that re-stamped or
 * signed it off: changed its `generated` or `verified` from what every
 * parent held, by `readStamp`, in one `git cat-file --batch` for them all.
 *
 * - A commit that added the record counts, and one that deleted it doesn't.
 *
 * - A commit whose parent held frontmatter that can't be read doesn't count,
 *   since what changed can't be told, so repairing a broken frontmatter
 *   isn't a re-stamp.
 *
 * - A merge that took the record from one side doesn't count, since that
 *   side's own commit did.
 *
 * - A record whose own history couldn't be read gets nothing, and so does
 *   one whose path has a line break, which `git cat-file --batch` can't
 *   name, and every record when git can't read the files, so the source
 *   rules skip them.
 *
 * - A record with uncommitted changes counts as re-stamped in the working
 *   tree by the same test, against the newest commit that changed it, which
 *   holds it as `HEAD` does: its stamp there, `generated` and `verified`
 *   together, can be read and differs from that commit's, or no commit has
 *   changed it yet; a clean one never does, and nor does one whose newest
 *   commit has no blob for it.
 *
 * @returns the commits, by the record's path from the repo root, the records
 *   re-stamped in the working tree, and why git couldn't say, for each
 *   record.
 */
function listStampCommits(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /**
   * The commits git knows to each path, newest first, by path from the repo
   * root.
   *
   * @example `new Map([["kb/a.md", [{ committedAt: 1790000000, … }]]])`
   */
  commits: ReadonlyMap<string, readonly PathCommit[]>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /**
   * Why git couldn't say, one line a record.
   *
   * @example `["Couldn't tell which commits re-stamped or signed off kb/a.md: …"]`
   */
  failures: string[];

  /**
   * The full hashes of each record's re-stamps and sign-offs, by its path
   * from the repo root.
   *
   * @example `new Map([["kb/a.md", new Set(["1a2b3c4d…"])]])`
   */
  stamps: Map<string, ReadonlySet<string>>;

  /**
   * The records re-stamped or signed off in the working tree, by path from
   * the repo root, as `UnseenCommits.hasUncommittedStamp` says.
   *
   * @example `new Set(["kb/a.md"])`
   */
  uncommittedStamps: Set<string>;
} {
  const { cited, commits, repoRoot } = params;
  const failures: string[] = [];
  const records = cited.flatMap(({ file, paths }) => {
    const own = commits.get(file.filePath);

    if (paths.length === 0 || own === undefined) {
      return [];
    }

    if (file.filePath.includes("\n")) {
      failures.push(
        `Couldn't tell which commits re-stamped or signed off ${file.filePath}: git cat-file can't read a path with a line break`
      );

      return [];
    }

    return [
      {
        filePath: file.filePath,
        isDirty: file
          .readChanges(file.filePath)
          .some(({ commit }) => commit === undefined),
        own,
        text: file.text,
      },
    ];
  });
  const names = records.flatMap(({ filePath, own }) =>
    own.flatMap(({ hash, parents }) =>
      [hash, ...parents].map((commit) => `${commit}:${filePath}`)
    )
  );
  const read =
    names.length === 0
      ? { isOk: true as const, value: new Map<string, string | undefined>() }
      : readTextsAt({ names: [...new Set(names)], repoRoot });
  const uncommittedStamps = new Set<string>();
  const stamps = new Map<string, ReadonlySet<string>>();

  if (!read.isOk) {
    return {
      failures: [
        ...failures,
        ...records.map(
          ({ filePath }) =>
            `Couldn't tell which commits re-stamped or signed off ${filePath}: ${read.reason}`
        ),
      ],
      stamps,
      uncommittedStamps,
    };
  }

  const texts = read.value;

  for (const { filePath, isDirty, own, text } of records) {
    const [newest] = own;
    const held =
      newest === undefined
        ? undefined
        : texts.get(`${newest.hash}:${filePath}`);

    // The newest commit to change the record holds it as `HEAD` does; one
    // with no blob for it, as when it deleted the record, or git names the
    // path another way, isn't a version to judge against, so the record
    // keeps its warnings.
    if (
      isDirty &&
      (newest === undefined || held !== undefined) &&
      isRestamp({ parentTexts: [held], stamp: readStamp(text) })
    ) {
      uncommittedStamps.add(filePath);
    }

    stamps.set(
      filePath,
      new Set(
        own
          .filter(({ hash, parents }) =>
            isRestamp({
              parentTexts: parents.map((parent) =>
                texts.get(`${parent}:${filePath}`)
              ),
              stamp: readStamp(texts.get(`${hash}:${filePath}`)),
            })
          )
          .map(({ hash }) => hash)
      )
    );
  }

  return { failures, stamps, uncommittedStamps };
}

/**
 * Read into `unseen`, for each record that cites a path, which commits to the
 * paths it cites aren't in the history of any commit that re-stamped or
 * signed it off, and the newest such commit.
 *
 * - With the commits' `order` from a history with no merge, a commit is in
 *   a record's history when it comes no earlier than the record's newest
 *   re-stamp or sign-off, so no more git is run.
 *
 * - Otherwise records with the same re-stamps and sign-offs share one
 *   `git rev-list`.
 *
 * - A record no commit re-stamped or signed off has seen none of them.
 *
 * - A record with no `stamps` gets nothing, and so does one whose commits
 *   git couldn't place, so the source rules skip it.
 *
 * @returns why git couldn't say, for each record.
 */
function listUnseenCommits(params: {
  /**
   * Each file read, with the paths in the repo its `sources` cite.
   *
   * @example `[{ file, paths: ["src/check.ts"] }]`
   */
  cited: readonly CitingFile[];

  /**
   * Every commit read, newest first, from a history with no merge; else
   * `undefined`.
   *
   * @example `["1a2b3c4d…", "5e6f7a8b…"]`
   */
  order: readonly string[] | undefined;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;

  /**
   * The full hashes of each record's re-stamps and sign-offs, by its path
   * from the repo root.
   *
   * @example `new Map([["kb/a.md", new Set(["1a2b3c4d…"])]])`
   */
  stamps: ReadonlyMap<string, ReadonlySet<string>>;

  /**
   * The records re-stamped or signed off in the working tree, by path from
   * the repo root, as `UnseenCommits.hasUncommittedStamp` says.
   *
   * @example `new Set(["kb/a.md"])`
   */
  uncommittedStamps: ReadonlySet<string>;

  /**
   * Where each record's unseen commits go, by its path from the repo root.
   *
   * @example `new Map()`
   */
  unseen: Map<string, UnseenCommits>;
}): string[] {
  const { cited, order, repoRoot, stamps, uncommittedStamps, unseen } = params;
  const failures: string[] = [];
  const groups = new Map<
    string,
    {
      /**
       * The full hashes of the commits that may be unseen, for the records in
       * this group.
       *
       * @example `new Set(["1a2b3c4d…"])`
       */
      candidates: Set<string>;

      /**
       * The full hashes of the commits that re-stamped or signed off these
       * records, newest first.
       *
       * @example `["1a2b3c4d…"]`
       */
      from: string[];

      /**
       * The records in the group, each with the last commit of its history
       * that re-stamped or signed it off.
       *
       * @example `[{ filePath: "docs/a.md", lastSeen: undefined }]`
       */
      records: {
        /** The record's path from the repo root. @example "docs/a.md" */
        filePath: string;

        /** That commit, when there is one. @example undefined */
        lastSeen: FileChange["commit"];
      }[];
    }
  >();

  for (const { file, paths } of cited) {
    const stamped = stamps.get(file.filePath);

    if (paths.length === 0 || stamped === undefined) {
      continue;
    }

    const seen = file
      .readChanges(file.filePath)
      .flatMap(({ commit }) =>
        commit !== undefined && stamped.has(commit.hash) ? [commit] : []
      );
    const from = seen.map(({ hash }) => hash);
    const key = from.join(" ");
    const group = groups.get(key) ?? {
      candidates: new Set<string>(),
      from,
      records: [],
    };

    for (const { commit } of paths.flatMap((filePath) =>
      file.readChanges(filePath)
    )) {
      if (commit !== undefined) {
        group.candidates.add(commit.hash);
      }
    }

    group.records.push({ filePath: file.filePath, lastSeen: seen[0] });
    groups.set(key, group);
  }

  for (const { candidates, from, records } of groups.values()) {
    const listed = placeCommits({ candidates, from, order, repoRoot });

    if (!listed.isOk) {
      failures.push(
        ...records.map(
          ({ filePath }) =>
            `Couldn't tell which commits are in the history of ${filePath}: ${listed.reason}`
        )
      );

      continue;
    }

    for (const { filePath, lastSeen } of records) {
      unseen.set(filePath, {
        hasUncommittedStamp: uncommittedStamps.has(filePath),
        lastSeen,
        unseen: listed.value,
      });
    }
  }

  return failures;
}

/**
 * Say which of some commits aren't in the history of any of a record's
 * re-stamps and sign-offs.
 *
 * - All of them, when it has none.
 *
 * - By their place in `order`, when the history has no merge.
 *
 * - Else by asking git.
 */
function placeCommits(params: {
  /**
   * The full hashes of the commits to place.
   *
   * @example `new Set(["1a2b3c4d…"])`
   */
  candidates: ReadonlySet<string>;

  /**
   * The full hashes of the record's re-stamps and sign-offs, newest first.
   *
   * @example `["5e6f7a8b…"]`
   */
  from: readonly string[];

  /**
   * Every commit read, newest first, from a history with no merge; else
   * `undefined`.
   *
   * @example `["1a2b3c4d…", "5e6f7a8b…"]`
   */
  order: readonly string[] | undefined;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): Outcome<ReadonlySet<string>> {
  const { candidates, from, order, repoRoot } = params;
  const [newest] = from;

  if (newest === undefined || candidates.size === 0) {
    return { isOk: true, value: candidates };
  }

  if (order === undefined) {
    return listUnreachedCommits({ commits: [...candidates], from, repoRoot });
  }

  return {
    isOk: true,
    value: new Set(
      order
        .slice(0, order.indexOf(newest))
        .filter((hash) => candidates.has(hash))
    ),
  };
}

/**
 * Read the history of each path into `history`: its uncommitted changes as
 * one change at the current time, then its commits, newest first, and its
 * commits as git read them, parents included, into `commits`.
 *
 * - Every path's history is read at once, and one path at a time only when
 *   that fails, as in a history with a merge, so a failure names its path.
 *
 * - A repo with no commits yet has no history to read.
 *
 * - A path git can't read has no history, so the source rules skip it.
 *
 * @returns why git couldn't read a path's history, and the commits' order.
 */
function readHistory(params: {
  /**
   * Where each path's commits go, as git read them, by path from the repo
   * root.
   *
   * @example `new Map()`
   */
  commits: Map<string, readonly PathCommit[]>;

  /** The paths to read, from the repo root. @example `["src/a.ts"]` */
  filePaths: readonly string[];

  /** Whether the branch has a commit for `git log` to read. @example true */
  hasHead: boolean;

  /**
   * Where each path's changes go, by path from the repo root.
   *
   * @example `new Map()`
   */
  history: Map<string, readonly FileChange[]>;

  /** The repo's root folder. @example "/home/me/repo" */
  repoRoot: string;
}): {
  /**
   * Why git couldn't read a path's history, by path from the repo root.
   *
   * @example `new Map([["sub/a.ts", "fatal: …"]])`
   */
  failures: Map<string, string>;

  /**
   * Every commit read, newest first, when every path was read at once from a
   * history with no merge; else `undefined`.
   *
   * @example `["1a2b3c4d…", "5e6f7a8b…"]`
   */
  order: readonly string[] | undefined;
} {
  const {
    commits: pathCommits,
    filePaths,
    hasHead,
    history,
    repoRoot,
  } = params;
  const failures = new Map<string, string>();
  const now = Math.floor(DateTime.utc().toSeconds());
  const uniquePaths = [...new Set(filePaths)];

  if (uniquePaths.length === 0) {
    return { failures, order: undefined };
  }

  const together = listPathChangesTogether({
    filePaths: uniquePaths,
    hasHead,
    repoRoot,
  });
  const read: {
    /** What reading the path's history gave. @example `{ isOk: true, … }` */
    changes: Outcome<PathChanges>;

    /** The path from the repo root. @example "docs/a.md" */
    filePath: string;
  }[] = together.isOk
    ? together.value.paths.map(({ changes, filePath }) => ({
        changes: { isOk: true, value: changes },
        filePath,
      }))
    : uniquePaths.map((filePath) => ({
        changes: listPathChanges({ filePath, hasHead, repoRoot }),
        filePath,
      }));

  for (const { changes, filePath } of read) {
    if (!changes.isOk) {
      failures.set(filePath, changes.reason);

      continue;
    }

    const { commits, isDirty } = changes.value;

    pathCommits.set(filePath, commits);
    history.set(filePath, [
      ...(isDirty ? [{ at: now, commit: undefined }] : []),
      ...commits.map(({ committedAt, hash, shortHash }) => ({
        at: committedAt,
        commit: { hash, shortHash },
      })),
    ]);
  }

  return { failures, order: together.isOk ? together.value.order : undefined };
}
