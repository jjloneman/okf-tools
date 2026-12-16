/*
 * Which frontmatter keys of a record changed in what they say since its base
 * copy, for `T006` and `T001`, and for picking the base copy itself.
 *
 * - Every key counts but the few in `EXEMPT_KEYS`, which say who wrote or
 *   signed the record, or how it's filed, so a key the spec adds, or a
 *   producer's own, counts with no edit here.
 *
 * - Values are compared as `content-values.ts` reads them, so quoting,
 *   layout and the order of keys don't count, and a link repaired after a
 *   move doesn't either (§5.2); a path may also follow a file that moved, as
 *   `ContentMoves` says.
 *
 * - Frontmatter that can't be read, or whose meaning isn't clear, such as
 *   `1` beside `"1"` as keys, can't be compared key by key, which is said
 *   apart from a change.
 */

import type { CheckedFile } from "./check-file.ts";

import { ABSENT, type ContentValue, readContent } from "./content-values.ts";
import { splitFrontmatter } from "./frontmatter/fence.ts";
import { FRONTMATTER_KEYS } from "./frontmatter/shared.ts";
import { RECORD_STATUSES } from "./frontmatter/types.ts";
import { toPathKey } from "./git.ts";
import { listSpellings, rewritePaths } from "./path-spellings.ts";

/** Where the files a record names went since its base copy was written. */
export type ContentMoves = {
  /**
   * The paths, from the repo root, that a bare path in the base copy may name
   * and that the base commit held, when its bundle read one from its root too.
   *
   * @example `new Set(["kb/sub/b.md"])`
   */
  heldPaths: ReadonlySet<string>;

  /**
   * Whether the base copy's bundle read a bare path from its root too, as
   * OKF v0.2 does.
   *
   * @example false
   */
  isBaseRootRelative: boolean;

  /**
   * Whether git couldn't say where every file went, so a path that only
   * follows one may read as changed.
   *
   * @example false
   */
  isIncomplete: boolean;

  /**
   * Whether the record's bundle reads a bare path from its root too.
   *
   * @example false
   */
  isRootRelative: boolean;

  /**
   * List the paths a file was at before it was moved whole to a path.
   *
   * @example `(filePath) => ["src/a.ts"]`
   */
  listRenames: PathLister;

  /**
   * List the modules whose code a split moved into a module.
   *
   * @example `(filePath) => ["src/a.ts"]`
   */
  listSplits: PathLister;
};

/** Lists the paths that led to a path, all from the repo root. */
export type PathLister = (filePath: string) => readonly string[];

/** A value's two versions. */
type Versions = {
  /** The value now. @example `{ kind: "absent" }` */
  after: ContentValue;

  /** The value in the base copy. @example `{ kind: "absent" }` */
  before: ContentValue;
};

/** The comparison of two versions with no file moved between them. */
export const NO_MOVES: ContentMoves = {
  heldPaths: new Set(),
  isBaseRootRelative: false,
  isIncomplete: false,
  isRootRelative: false,
  listRenames: () => [],
  listSplits: () => [],
};

/**
 * The keys whose change never counts.
 *
 * - `generated`, `verified` and the re-stamp's reason say who wrote or
 *   signed the record and when, which a re-stamp and a sign-off write.
 *
 * - `tags` file the record, and `stale_after`, which `okf verify` writes,
 *   says when to look at it again, not what it says (§5.2, §5.5).
 */
const EXEMPT_KEYS: ReadonlySet<string> = new Set([
  FRONTMATTER_KEYS.generated,
  FRONTMATTER_KEYS.restampReason,
  FRONTMATTER_KEYS.staleAfter,
  FRONTMATTER_KEYS.tags,
  FRONTMATTER_KEYS.verified,
]);

/**
 * A GitHub permalink to a file at a commit, whose full hash is 40 hex
 * digits: what's before the hash, and what's after it.
 */
const PERMALINK = new RegExp(
  [
    String.raw`^(?<head>https://github\.com/[^/]+/[^/]+/blob/)`,
    String.raw`[\da-f]{40}(?<tail>/.+)$`,
  ].join(""),
  "u"
);

/** The statuses a re-stamp and a sign-off move a record between. */
const SETTLED_STATUSES: ReadonlySet<string> = new Set([
  RECORD_STATUSES.draft,
  RECORD_STATUSES.stable,
]);

/** The keys of a `sources` entry that following its file may rewrite. */
const SOURCE_KEYS = {
  id: "id",
  resource: "resource",
  title: "title",
} as const;

/** The key whose entries are matched one by one, in any order. */
const SOURCES_KEY = "sources";

/**
 * List the top-level frontmatter keys that say something else in one version
 * of a record than in another, sorted.
 *
 * @returns the keys, or `undefined` when either version's frontmatter can't
 *   be compared key by key.
 */
export function listChangedKeys(params: {
  /** The record now. @example `readCheckedFile({ … })` */
  after: CheckedFile;

  /** Its base copy, where it was. @example `readBaseFile(file)` */
  before: CheckedFile;

  /**
   * Where the files it names went, or nothing for none moved.
   *
   * @example `{ listRenames: () => ["src/a.ts"], … }`
   */
  moves?: ContentMoves;
}): string[] | undefined {
  const { after, before, moves = NO_MOVES } = params;
  const isSameText = readHead(after) === readHead(before);

  // Most records are compared with a copy whose frontmatter is the same, so
  // none of their values are read.
  if (
    isSameText &&
    after.filePath === before.filePath &&
    after.bundleDir === before.bundleDir
  ) {
    return [];
  }

  const now = readContent({
    file: after,
    isRootRelative: moves.isRootRelative,
  });
  const held = readContent({
    file: {
      ...before,
      doesExist: (filePath) => moves.heldPaths.has(filePath),
    },
    isRootRelative: moves.isBaseRootRelative,
  });

  if (now === undefined || held === undefined) {
    return isSameText ? [] : undefined;
  }

  return [...new Set([...held.keys(), ...now.keys()])]
    .filter(
      (key) =>
        !isKept({
          after: now.get(key) ?? ABSENT,
          before: held.get(key) ?? ABSENT,
          key,
          moves,
        })
    )
    .sort();
}

/** Say whether a path is one of some paths, however each is composed. */
function includesPath(params: {
  /** The path to look for. @example "src/a.ts" */
  filePath: string;

  /** The paths to look in. @example `["src/a.ts"]` */
  paths: readonly string[];
}): boolean {
  const { filePath, paths } = params;

  return paths.some((each) => toPathKey(each) === toPathKey(filePath));
}

/** Say whether a key's change doesn't count, or its value is the same. */
function isKept(
  params: {
    /** The key. @example "description" */
    key: string;

    /** Where the files it names went. @example `NO_MOVES` */
    moves: ContentMoves;
  } & Versions
): boolean {
  const { after, before, key, moves } = params;

  if (EXEMPT_KEYS.has(key)) {
    return true;
  }

  if (key === SOURCES_KEY) {
    return isSameSources({ after, before, moves });
  }

  return (
    (key === FRONTMATTER_KEYS.status &&
      isSettledStatus(after) &&
      isSettledStatus(before)) ||
    isSameValue({ after, before, listRenames: moves.listRenames })
  );
}

/**
 * Say whether a `sources` entry only follows its file to the path it moved
 * to: its `resource` names the file there, its `title` is the same or has
 * only the path rewritten, as `okf format` rewrites it, and nothing else
 * changed.
 */
function isRenamedEntry(
  params: {
    /** Lists where a file was. @example `() => ["src/a.ts"]` */
    listRenames: PathLister;
  } & Versions
): boolean {
  const { after, before, listRenames } = params;
  const { resource, title } = SOURCE_KEYS;
  const to = readEntryValue({ entry: after, key: resource });
  const from = readEntryValue({ entry: before, key: resource });

  if (
    from.kind !== "path" ||
    to.kind !== "path" ||
    from.suffix !== to.suffix ||
    !isSameBeside({ after, before, keys: [resource, title] })
  ) {
    return false;
  }

  const isSameTitle = isSameBeside({ after, before, keys: [resource] });
  const newTitle = readEntryValue({ entry: after, key: title });
  const oldTitle = readEntryValue({ entry: before, key: title });

  return to.readings.some((renamedTo) =>
    from.readings
      .filter((filePath) =>
        includesPath({ filePath, paths: listRenames(renamedTo) })
      )
      .some(
        (filePath) =>
          isSameTitle ||
          (newTitle.kind === "scalar" &&
            oldTitle.kind === "scalar" &&
            newTitle.text ===
              rewritePaths({
                spellings: listSpellings({
                  renamed: { path: filePath, renamedTo, resource: to.written },
                  resource: from.written,
                }),
                text: oldTitle.text,
              }))
      )
  );
}

/**
 * Say whether a `sources` entry is the same but for the commit its GitHub
 * permalink is pinned to, which is link repair (§5.2).
 */
function isRepinnedEntry({ after, before }: Versions): boolean {
  const key = SOURCE_KEYS.resource;
  const [to, from] = [after, before].map((entry) => {
    const value = readEntryValue({ entry, key });

    return value.kind === "scalar"
      ? PERMALINK.exec(value.text)?.groups
      : undefined;
  });

  return (
    isSameBeside({ after, before, keys: [key] }) &&
    to !== undefined &&
    to.head === from?.head &&
    to.tail === from?.tail
  );
}

/** Say whether two `sources` entries differ only in some of their keys. */
function isSameBeside(
  params: {
    /** The keys that may differ. @example `["resource", "title"]` */
    keys: readonly string[];
  } & Versions
): boolean {
  const { after, before, keys } = params;
  const drop = (value: ContentValue): ContentValue =>
    value.kind === "map"
      ? {
          entries: new Map(
            [...value.entries].filter(([key]) => !keys.includes(key))
          ),
          kind: "map",
        }
      : value;

  return isSameValue({
    after: drop(after),
    before: drop(before),
    listRenames: NO_MOVES.listRenames,
  });
}

/**
 * Say whether a record cites the same sources, in any order, each the same or
 * following its file.
 *
 * - Entries are paired one to one, the same ones first, then those that
 *   follow a whole move or a re-pinned permalink.
 *
 * - After a split, one entry may become several, so each entry left over must
 *   follow one the base copy held, and each one taken out must be followed
 *   by one of those.
 */
function isSameSources(
  params: {
    /** Where the cited files went. @example `NO_MOVES` */
    moves: ContentMoves;
  } & Versions
): boolean {
  const { after, before, moves } = params;
  const { listRenames, listSplits } = moves;
  const held = toEntries(before);
  const changed = pairEntries({
    after: toEntries(after),
    before: held,
    isPair: (versions) =>
      isSameValue({ listRenames: NO_MOVES.listRenames, ...versions }),
  });
  const left = pairEntries({
    ...changed,
    isPair: (versions) =>
      isRenamedEntry({ listRenames, ...versions }) || isRepinnedEntry(versions),
  });

  return (
    left.after.every((entry) =>
      held.some((from) =>
        isSplitEntry({ after: entry, before: from, listSplits })
      )
    ) &&
    left.before.every((from) =>
      left.after.some((entry) =>
        isSplitEntry({ after: entry, before: from, listSplits })
      )
    )
  );
}

/**
 * Say whether two values say the same: a path when it names the same file,
 * or one that moved there, and any other value when OKF reads it alike.
 */
function isSameValue(
  params: {
    /** Lists where a file was. @example `() => ["src/a.ts"]` */
    listRenames: PathLister;
  } & Versions
): boolean {
  const { after, before, listRenames } = params;

  if (after.kind === "list" && before.kind === "list") {
    return (
      after.items.length === before.items.length &&
      after.items.every((item, index) =>
        before.items
          .slice(index, index + 1)
          .every((from) =>
            isSameValue({ after: item, before: from, listRenames })
          )
      )
    );
  }

  if (after.kind === "map" && before.kind === "map") {
    return [...new Set([...after.entries.keys(), ...before.entries.keys()])]
      .map((key) => ({
        after: after.entries.get(key) ?? ABSENT,
        before: before.entries.get(key) ?? ABSENT,
      }))
      .every((versions) => isSameValue({ listRenames, ...versions }));
  }

  if (after.kind === "path" && before.kind === "path") {
    return (
      after.suffix === before.suffix &&
      after.readings
        .flatMap((filePath) => [filePath, ...listRenames(filePath)])
        .some((filePath) => includesPath({ filePath, paths: before.readings }))
    );
  }

  return after.kind === "scalar" && before.kind === "scalar"
    ? after.text === before.text && after.type === before.type
    : after.kind === before.kind;
}

/** Say whether a status is one a re-stamp or a sign-off writes, or none. */
function isSettledStatus(value: ContentValue): boolean {
  return (
    value.kind === "absent" ||
    (value.kind === "scalar" && SETTLED_STATUSES.has(value.text))
  );
}

/**
 * Say whether a `sources` entry follows code a split moved out of another's
 * module, with nothing but its `id`, `resource` and `title` changed.
 */
function isSplitEntry(
  params: {
    /** Lists the modules a module's code was in. @example `() => []` */
    listSplits: PathLister;
  } & Versions
): boolean {
  const { after, before, listSplits } = params;
  const key = SOURCE_KEYS.resource;
  const to = readEntryValue({ entry: after, key });
  const from = readEntryValue({ entry: before, key });

  return (
    to.kind === "path" &&
    from.kind === "path" &&
    to.readings
      .flatMap(listSplits)
      .some((filePath) => includesPath({ filePath, paths: from.readings })) &&
    isSameBeside({ after, before, keys: Object.values(SOURCE_KEYS) })
  );
}

/** Pair entries one to one, and list those left over on each side. */
function pairEntries(params: {
  /** The entries now. @example `[{ kind: "map", … }]` */
  after: readonly ContentValue[];

  /** The entries in the base copy. @example `[{ kind: "map", … }]` */
  before: readonly ContentValue[];

  /** Whether an entry is another's later version. @example `() => true` */
  isPair: (versions: Versions) => boolean;
}): {
  /** The entries now with no pair. @example `[]` */
  after: ContentValue[];

  /** The base copy's entries with no pair. @example `[]` */
  before: ContentValue[];
} {
  const { after, before, isPair } = params;
  const unpaired = [...before];

  return {
    after: after.filter((entry) => {
      const index = unpaired.findIndex((from) =>
        isPair({ after: entry, before: from })
      );

      if (index !== -1) {
        unpaired.splice(index, 1);
      }

      return index === -1;
    }),
    before: unpaired,
  };
}

/** Read one of a `sources` entry's values, absent when it has none. */
function readEntryValue(params: {
  /** The entry. @example `{ entries: new Map(), kind: "map" }` */
  entry: ContentValue;

  /** The key. @example "title" */
  key: string;
}): ContentValue {
  const { entry, key } = params;

  return (entry.kind === "map" ? entry.entries.get(key) : undefined) ?? ABSENT;
}

/**
 * Read a file's frontmatter as text, with LF line breaks, so a checkout that
 * writes CRLF doesn't read as a change.
 */
function readHead(file: CheckedFile): string | undefined {
  return splitFrontmatter(file.text)?.text.replaceAll("\r\n", "\n");
}

/** Read `sources` as its entries, a bare mapping as one (§11.2). */
function toEntries(sources: ContentValue): readonly ContentValue[] {
  if (sources.kind === "absent") {
    return [];
  }

  return sources.kind === "list" ? sources.items : [sources];
}
