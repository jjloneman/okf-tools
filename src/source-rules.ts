/*
 * The source rules `okf check` runs beside the trust rules: whether a file a
 * record cites in `sources` changed in a commit outside the history of the
 * record's re-stamps and sign-offs, or has uncommitted changes, which git
 * shows.
 *
 * - Only a `sources[].resource` that resolves to a path in the repo is
 *   checked, by §6's rules; a URL, and a scope descriptor, which has a space
 *   a path would percent-encode, are skipped.
 *
 * - A path may leave the bundle, since a record written from code cites the
 *   code. Its history and whether it exists are read, and, for a JavaScript
 *   or TypeScript file, its text before and after, by `import-only.ts`.
 *
 * - They work at file level, so a change that leaves the record true is
 *   still reported, apart from a module's named imports moving to another
 *   module; judging the prose is the review skill's audit mode.
 *
 * - `T007` is a notice, not a warning, so `--strict` doesn't fail on it: a
 *   cited file's change leaves the record's content as it was, so OKF v0.3
 *   §5.2 gives it no new `generated.at`, and only a new sign-off answers it.
 */
import { DateTime } from "luxon";

import type { CheckRule, RuleHit } from "./check-engine.ts";

import {
  type CheckedFile,
  type FileChange,
  readNodeLine,
} from "./check-file.ts";
import { readCitedSources, writeSourceResource } from "./cited-sources.ts";
import { splitFrontmatter } from "./frontmatter/fence.ts";
import { isGeneratedAhead, isVerifiedAhead } from "./frontmatter/read.ts";
import { parseFrontmatter, toSeconds } from "./frontmatter/shared.ts";
import {
  citeRenamedSources,
  type SourceRename,
} from "./frontmatter/sources.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import { readTimestamp } from "./frontmatter/values.ts";
import { toPathKey } from "./git.ts";
import { isPlainObject } from "./json.ts";
import { buildSourceChangeFacts } from "./source-facts.ts";
import {
  type ParsedFile,
  readEvents,
  readParsed,
  withConcept,
} from "./spec-readers.ts";
import { readChangedAt } from "./trust-rules.ts";

/**
 * What `T007` says to do, after what changed, which `okf verify` leaves out
 * when it names the change.
 */
export const SOURCE_CHANGED_ADVICE =
  "check the record still holds, then verify it again with okf verify, or edit it and re-stamp it if it no longer does";

/** `T007`, which `okf verify` also runs to find the records to renew. */
export const SOURCE_CHANGED_RULE: CheckRule = {
  checkFile: checkSourceChanged,
  code: "T007",
  name: "source-changed",
  severity: "info",
};

/**
 * What `T007` says of a cited path with uncommitted changes, after the
 * path, which has no space in it, so `okf verify` can tell the case apart.
 */
export const UNCOMMITTED_CHANGE = " has uncommitted changes";

/** The source rules, by code. */
export const SOURCE_RULES: readonly CheckRule[] = [
  SOURCE_CHANGED_RULE,
  {
    checkFile: checkSourceGone,
    code: "T008",
    name: "source-gone",
    severity: "error",
  },
];

/**
 * A record's `generated` and `verified`, as `readStamp` reads them, for
 * telling which of its commits re-stamped or signed it off.
 */
export type RecordStamp = {
  /**
   * Its `generated`, by what it means, as JSON with every mapping's keys
   * sorted, or `null` when it has none.
   *
   * @example `'{"at":"2026-10-01T15:00:00Z","by":"claude-code/1.0"}'`
   */
  generated: string;

  /**
   * Each `verified` entry with both a `by` and an `at`, as the JSON of the
   * pair, `[by, at]`.
   *
   * @example `new Set(['["human:a","2026-10-02T15:00:00Z"]'])`
   */
  signOffs: ReadonlySet<string>;
};

/**
 * List each `resource` of a record that git renamed with no change, with
 * the old and new paths and the `resource` that names where it is now,
 * for `T008` and its fix; one no `resource` can name is left out.
 */
export function listRenamedSources(
  file: CheckedFile
): Map<string, SourceRename> {
  const parsed = readParsed(file);

  return mapRenames(
    (parsed === undefined ? [] : readCitedSources(parsed)).map((source) => ({
      ...source,
      renamed: readRenamedSource({ file, ...source }),
    }))
  );
}

/**
 * Read the paths in the repo a record's `sources` cite, each once, or none
 * for a file that isn't a concept.
 */
export function readSourcePaths(file: CheckedFile): string[] {
  const parsed = readParsed(file);

  return file.kind === "markdown" && parsed !== undefined
    ? [...new Set(readCitedSources(parsed).map(({ path }) => path))]
    : [];
}

/**
 * Read a record's `generated` and `verified`, for telling which of its
 * commits re-stamped or signed it off, or `undefined` when the text has no
 * frontmatter YAML can read.
 *
 * - By what they mean, every mapping's keys sorted, so a change of layout,
 *   flow or block, or of key order, isn't a re-stamp.
 *
 * - `verified` is read as its entries' `by` and `at` pairs, a bare mapping
 *   as one entry, as OKF reads it, and an entry missing either as none, so
 *   a change of its order or form, or a duplicate, reads the same.
 *
 * - An alias that can't be resolved, one that expands past the parser's
 *   limit, or one that loops back on itself reads as `undefined`, since a
 *   past commit's frontmatter is never checked before it's read.
 */
export function readStamp(text: string | undefined): RecordStamp | undefined {
  const block = text === undefined ? undefined : splitFrontmatter(text);

  if (block === undefined) {
    return undefined;
  }

  const doc = parseFrontmatter(block.text);

  if (doc.errors.length > 0) {
    return undefined;
  }

  try {
    const data: unknown = doc.toJS();
    const fields = new Map(
      typeof data === "object" && data !== null ? Object.entries(data) : []
    );

    return {
      generated: JSON.stringify(fields.get("generated") ?? null, sortKeys),
      signOffs: readSignOffPairs(fields.get("verified")),
    };
  } catch {
    return undefined;
  }
}

/**
 * Note a cited path changed since the record was last written or
 * signed off.
 *
 * - A commit counts when it isn't in the history of a commit that re-stamped
 *   or signed off the record, changing its `generated` or gaining or
 *   renewing a `verified` entry, so a rebase, which resets every committer
 *   time, doesn't make a commit the record built on read as new, a merged
 *   branch's commit counts whenever it was made, and an edit that didn't
 *   re-stamp, such as to `tags` alone, an `okf format`, or a revoked
 *   sign-off, doesn't hide one.
 *
 * - While the record has an uncommitted re-stamp or sign-off, as `okf touch`
 *   makes, judged against `HEAD` as a commit is against its parents, a
 *   commit counts only when it's also later than the later of
 *   `generated.at` and the latest sign-off, since git can't say what an
 *   uncommitted re-stamp saw; a record no commit re-stamped or signed off is
 *   judged by that time alone.
 *
 * - Uncommitted changes count unless the record has an uncommitted re-stamp
 *   or sign-off too; an uncommitted edit that is neither, such as an
 *   `okf format` fix, is judged as its commit will be, so it hides nothing.
 *
 * - A JavaScript or TypeScript file that, with no uncommitted changes,
 *   differs from what the record's newest re-stamp or sign-off held only in
 *   its layout and where its named imports come from doesn't count, as
 *   `UnseenCommits.importOnlyPaths` says.
 *
 * - A file renamed with no change, or a module with none but where its
 *   imports come from, from a path the record cited at its
 *   newest re-stamp or sign-off doesn't count, as
 *   `UnseenCommits.renamedPaths` says.
 *
 * - When git couldn't read the record's history, or say which commits it
 *   holds, the record is skipped, as `okf check` says on stderr.
 *
 * - A path that no longer exists is `T008`'s.
 */
function checkSourceChanged(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const writtenAt = readWrittenAt(parsed);

    if (writtenAt === undefined) {
      return [];
    }

    const seen = file.readUnseenCommits(file.filePath);

    if (seen === undefined) {
      return [];
    }

    const {
      hasUncommittedStamp,
      importOnlyPaths,
      lastSeen,
      renamedPaths,
      unseen,
    } = seen;
    const renamedTo = new Set([...renamedPaths.values()].map(toPathKey));
    const isUnseen = ({ at, commit }: FileChange): boolean =>
      commit === undefined
        ? !hasUncommittedStamp
        : unseen.has(commit.hash) &&
          ((!hasUncommittedStamp && lastSeen !== undefined) || at > writtenAt);

    return readCitedSources(parsed).flatMap(({ node, path, resource }) => {
      if (
        !file.doesExist(path) ||
        importOnlyPaths.has(path) ||
        renamedTo.has(toPathKey(path))
      ) {
        return [];
      }

      const [change] = file
        .readChanges(path)
        .filter(isUnseen)
        .sort((left, right) => right.at - left.at);

      if (change === undefined) {
        return [];
      }

      const since = `since the record was last written or signed off, at ${formatSeconds(writtenAt)}`;

      return [
        {
          line: readNodeLine({ file, node }),
          message: `${describeChange({ change, lastSeen, resource, since })}; ${SOURCE_CHANGED_ADVICE}`,
          ...(change.commit === undefined
            ? {}
            : {
                sourceChange: buildSourceChangeFacts({
                  commit: change.commit.hash,
                  parsed,
                }),
              }),
          sources: [{ path, resource }],
        },
      ];
    });
  });
}

/**
 * Fail a cited path that git history has but the working tree doesn't.
 *
 * - When git renamed it with no change since the record's newest re-stamp
 *   or sign-off, the message names the new path, written as `okf format`
 *   writes it, as `UnseenCommits.renamedPaths` says.
 */
function checkSourceGone(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const gone = readCitedSources(parsed)
      .filter(
        ({ path }) => !file.doesExist(path) && file.readChanges(path).length > 0
      )
      .map((source) => ({
        ...source,
        renamed: readRenamedSource({ file, ...source }),
      }));
    const renames = mapRenames(gone);

    // Planned once for the record, as `okf format` makes it, since the fix
    // refuses the whole record when it refuses any one rename.
    const isFixable =
      renames.size > 0 && citeRenamedSources({ renames, text: file.text }).isOk;

    return gone.map(({ node, renamed, resource }) => ({
      line: readNodeLine({ file, node }),
      message: describeGone({ isFixable, renamed, resource }),
    }));
  });
}

/**
 * Say how a cited path changed.
 *
 * - By uncommitted changes.
 *
 * - By a commit missing from the history of the record's last re-stamp or
 *   sign-off.
 *
 * - For a record no commit re-stamped or signed off, by a commit later than
 *   when it was written.
 */
function describeChange(params: {
  /**
   * The change to the cited path.
   *
   * @example `{ at: 1790000000, commit: { hash: "1a2b…", shortHash: "1a2b" } }`
   */
  change: FileChange;

  /**
   * The record's last commit that re-stamped or signed it off, or
   * `undefined` when none did.
   *
   * @example `{ hash: "5e6f…", shortHash: "5e6f7a8" }`
   */
  lastSeen: FileChange["commit"];

  /** The `resource` as written. @example "../../src/check.ts" */
  resource: string;

  /**
   * When the record was last written or signed off, as the message says it.
   *
   * @example "since the record was last written or signed off, at …"
   */
  since: string;
}): string {
  const { change, lastSeen, resource, since } = params;

  if (change.commit === undefined) {
    return `source ${resource}${UNCOMMITTED_CHANGE} ${since}`;
  }

  const changed = `source ${resource} changed in ${change.commit.shortHash}, at ${formatSeconds(change.at)}`;

  return lastSeen === undefined
    ? `${changed}, ${since}`
    : `${changed}, which isn't in the history of the record's last re-stamp or sign-off, ${lastSeen.shortHash}`;
}

/**
 * Say that a cited path is gone, and where to cite it now when git renamed
 * it with no change: as `okf format` writes it, or from the repo root when
 * it can't be written as a `resource`.
 *
 * - It says to run `okf format` only when the fix would make the record's
 *   edits, as planned, so it never names a fix that's refused.
 */
function describeGone(params: {
  /**
   * Whether `okf format` would cite every renamed source of the record
   * where it is now.
   *
   * @example true
   */
  isFixable: boolean;

  /**
   * Where git renamed the path with no change, or a module with none but
   * where its imports come from, as `readRenamedSource` reads it, or
   * `undefined` when it didn't.
   *
   * @example `{ renamedTo: "src/lib/a.ts", written: "../../src/lib/a.ts" }`
   */
  renamed: ReturnType<typeof readRenamedSource>;

  /** The `resource` as written. @example "../../src/a.ts" */
  resource: string;
}): string {
  const { isFixable, renamed, resource } = params;

  if (renamed === undefined) {
    return `source ${resource} no longer exists, though git history has it; cite where it is now, or remove the source`;
  }

  const { isImportOnly, renamedTo, written } = renamed;
  const where = written ?? `${renamedTo}, from the repo root`;
  const moved = isImportOnly
    ? `source ${resource} was moved to ${where}, with no change but its layout and where its imports come from`
    : `source ${resource} was renamed with no change to ${where}`;

  return isFixable && written !== undefined
    ? `${moved}; run okf format to cite it there, which keeps generated and status`
    : `${moved}; cite it there by hand`;
}

/** Write whole seconds since the epoch as a UTC date-time. */
function formatSeconds(seconds: number): string {
  return DateTime.fromSeconds(seconds, { zone: "utc" }).toFormat(
    "yyyy-MM-dd'T'HH:mm:ss'Z'"
  );
}

/**
 * Map each renamed `resource` to where its file went: the old and new
 * paths, and the `resource` that names the new one, leaving out one no
 * `resource` can name.
 */
function mapRenames(
  sources: readonly {
    /** The cited path, from the repo root. @example "src/a.ts" */
    path: string;

    /**
     * Where git renamed it, or `undefined` when it didn't.
     *
     * @example `{ renamedTo: "src/lib/a.ts", written: "../src/lib/a.ts" }`
     */
    renamed: ReturnType<typeof readRenamedSource>;

    /** The `resource` as written. @example "../src/a.ts" */
    resource: string;
  }[]
): Map<string, SourceRename> {
  return new Map(
    sources.flatMap(({ path, renamed, resource }) =>
      renamed?.written === undefined
        ? []
        : [
            [
              resource,
              { path, renamedTo: renamed.renamedTo, resource: renamed.written },
            ] as const,
          ]
    )
  );
}

/**
 * Read where git renamed a cited path with no change, when it's gone from
 * the working tree, and the `resource` that names the new path, for `T008`
 * and its fix, or `undefined` when it wasn't renamed so.
 *
 * - `written` is `undefined` when no `resource` can name the new path, as
 *   `writeSourceResource` says.
 */
function readRenamedSource(params: {
  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The cited path, from the repo root. @example "src/a.ts" */
  path: string;

  /** The `resource` as written. @example "../../src/a.ts" */
  resource: string;
}):
  | {
      /**
       * Whether the module changed in where its imports come from, rather
       * than not at all.
       *
       * @example false
       */
      isImportOnly: boolean;

      /** The new path, from the repo root. @example "src/lib/a.ts" */
      renamedTo: string;

      /** The `resource` naming it. @example "../../src/lib/a.ts" */
      written: string | undefined;
    }
  | undefined {
  const { file, path, resource } = params;
  const seen = file.readUnseenCommits(file.filePath);
  const key = toPathKey(path);
  const renamedTo = seen?.renamedPaths.get(key);

  return seen === undefined || renamedTo === undefined || file.doesExist(path)
    ? undefined
    : {
        isImportOnly: seen.importOnlyRenames.has(key),
        renamedTo,
        written: writeSourceResource({ file, path: renamedTo, resource }),
      };
}

/**
 * Read a `verified` value's entries as the JSON of each `[by, at]` pair,
 * where both are text that isn't empty, as the failsafe schema reads every
 * scalar; a bare mapping is one entry, and any other value none.
 */
function readSignOffPairs(verified: unknown): Set<string> {
  const entries: unknown[] = Array.isArray(verified) ? verified : [verified];

  return new Set(
    entries.flatMap((entry) => {
      const fields = new Map(
        typeof entry === "object" && entry !== null ? Object.entries(entry) : []
      );
      const by: unknown = fields.get("by");
      const at: unknown = fields.get("at");

      return typeof by === "string" &&
        by !== "" &&
        typeof at === "string" &&
        at !== ""
        ? [JSON.stringify([by, at])]
        : [];
    })
  );
}

/**
 * Read the later of `generated.at` and the latest sign-off, in whole seconds
 * since the epoch, or `undefined` when neither can be read.
 *
 * - A `generated.at` or a sign-off later than now is left out, as `T003`
 *   and `T004` warn, so it can't hide a source change until the clock
 *   passes it.
 */
function readWrittenAt(parsed: ParsedFile): number | undefined {
  const signedAt = readEvents(parsed)
    .map(({ at }) => readTimestamp(at))
    .filter(
      (value) => !isVerifiedAhead({ generatedAt: undefined, verifiedAt: value })
    );
  const generatedAt = readTimestamp(readChangedAt(parsed));
  const times = [
    ...(isGeneratedAhead({ generatedAt, verifiedAt: undefined })
      ? []
      : [generatedAt]),
    ...signedAt,
  ].flatMap((value) => {
    const time = value === undefined ? undefined : readTime(value);

    return time?.isValid === true ? [toSeconds(time)] : [];
  });

  return times.length === 0 ? undefined : Math.max(...times);
}

/**
 * Sort a mapping's keys, as `JSON.stringify` replaces each value, so two
 * mappings that mean the same are written the same.
 */
function sortKeys(_key: string, value: unknown): unknown {
  return isPlainObject(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([left], [right]) =>
          left.localeCompare(right)
        )
      )
    : value;
}
