/*
 * A record's frontmatter as the values it says, for `content-keys.ts` to
 * compare with another version's.
 *
 * - Values are read as OKF reads them (§4, §11.2), so quoting, layout and
 *   the order of keys are gone, and a null, an empty string or an empty list
 *   is the same as none.
 *
 * - A number or a boolean keeps its text beside what it reads as, so `1.0`
 *   and `1.00` differ, as the merge driver's `isSameMeaning` judges them.
 *
 * - A path is read as the files it may name, from its own version's folder
 *   and bundle, so the same file named from two folders reads the same.
 */

import path from "node:path";
import { type Document, isMap, isScalar, isSeq } from "yaml";

import type { CheckedFile } from "./check-file.ts";

import { readKeyIdentity } from "./frontmatter/core-schema.ts";
import { findAmbiguity } from "./frontmatter/meaning.ts";
import { resolveAlias } from "./frontmatter/shared.ts";
import { isBlank } from "./frontmatter/values.ts";
import { decodePath, hasScheme, splitSuffix } from "./markdown.ts";
import { isScopeDescriptor, listPathFields } from "./migrate-paths.ts";

/** A list, a mapping, a path, any other single value, or none. */
export type ContentValue =
  | {
      /** Any other single value. @example "scalar" */
      kind: "scalar";

      /** Its text. @example "0x1F" */
      text: string;

      /**
       * What YAML 1.2's core schema reads it as, so a number differs from
       * the same digits in quotes.
       *
       * @example `readKeyIdentity(node)`
       */
      type: string;
    }
  | {
      /** Its items, in order. @example `[{ kind: "absent" }]` */
      items: readonly ContentValue[];

      /** A list. @example "list" */
      kind: "list";
    }
  | {
      /** Its values, by key. @example `new Map([["id", { … }]])` */
      entries: ReadonlyMap<string, ContentValue>;

      /** A mapping. @example "map" */
      kind: "map";
    }
  | {
      /** None: no value, a null, `""` or `[]` (§11.2). @example "absent" */
      kind: "absent";
    }
  | PathValue;

/** A path in a field OKF reads as one (§6.2). */
export type PathValue = {
  /** A path. @example "path" */
  kind: "path";

  /**
   * The path it names, from the repo root, or each one it may name when
   * nothing is at any of them.
   *
   * @example `["src/a.ts"]`
   */
  readings: readonly string[];

  /** Its `#fragment` or `?query`, if any. @example "#L10" */
  suffix: string;

  /** The path as written. @example "../../src/a.ts" */
  written: string;
};

/** What reading a file's values needs: the file, and its bundle's rule. */
export type ReadContentParams = {
  /**
   * The file, whose `doesExist` says what was there when it was written.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /**
   * Whether its bundle reads a bare path from its root too, as OKF v0.2
   * does.
   *
   * @example false
   */
  isRootRelative: boolean;
};

/** What reading a node needs: where it is, and the path fields there. */
type ReadValueParams = {
  /** The frontmatter. @example `parseFrontmatter("title: A")` */
  doc: Document;

  /** The node, which may be an alias or missing. @example `pair.value` */
  node: unknown;

  /** The path fields, by node. @example `new Map()` */
  paths: ReadonlyMap<unknown, PathValue>;
};

/** No value, as a missing key reads. */
export const ABSENT: ContentValue = { kind: "absent" };

/** A path that names one file whatever the bundle: `/a`, `./a` or `../a`. */
const ANCHORED_PATH = /^(?:\/|\.{1,2}\/)/u;

/** A URL with no scheme, or an in-page anchor, which names no file (§6). */
const EXTERNAL_TARGET = /^(?:\/\/|#)/u;

/** A path, from the repo root, that leaves the repo: `..` or `../a`. */
const OUTSIDE_REPO = /^\.\.(?:\/|$)/u;

/**
 * List the files a record's path fields may name, from the repo root, each
 * once.
 *
 * - One outside the repo is left out, since naming it makes git fail the
 *   whole `git cat-file --batch` it's read in.
 */
export function listNamedPaths(params: ReadContentParams): string[] {
  return [
    ...new Set(
      [...readPathValues(params).values()]
        .flatMap(({ readings }) => readings)
        .filter((filePath) => !OUTSIDE_REPO.test(filePath))
    ),
  ];
}

/**
 * Read a file's frontmatter as its top-level keys' values, or `undefined`
 * when it can't be read, or its meaning isn't clear.
 */
export function readContent(
  params: ReadContentParams
): ReadonlyMap<string, ContentValue> | undefined {
  const { frontmatter } = params.file;

  if (
    frontmatter.kind !== "parsed" ||
    findAmbiguity(frontmatter.doc) !== undefined
  ) {
    return undefined;
  }

  const { doc, map } = frontmatter;

  try {
    // The parser refuses to expand an alias used too many times, so it's
    // asked before the values are read with every alias followed.
    doc.toJS({ mapAsMap: true });
  } catch {
    return undefined;
  }

  return readEntries({ doc, node: map, paths: readPathValues(params) });
}

/** Read a mapping's values by key, leaving out those that say nothing. */
function readEntries(
  params: ReadValueParams
): ReadonlyMap<string, ContentValue> {
  const { doc, node, paths } = params;

  return new Map(
    (isMap(node) ? node.items : [])
      .map(({ key, value }) => {
        const name = resolveAlias({ doc, node: key });

        return [
          isScalar(name) ? String(name.value) : JSON.stringify(name),
          readValue({ doc, node: value, paths }),
        ] as const;
      })
      .filter(([, value]) => value.kind !== "absent")
  );
}

/**
 * Read each path field that names a file in the repo, by its node: not a
 * URL, an in-page anchor, or a scope descriptor (§5.1, §6).
 *
 * - A bare path in a v0.2 bundle names the file in its own folder, and the one
 *   from the bundle's root only when its folder has none, as `resolvePath`
 *   reads it (§6.2), so one repointed from the first to the second differs.
 */
function readPathValues(
  params: ReadContentParams
): ReadonlyMap<unknown, PathValue> {
  const { file, isRootRelative } = params;
  const fields =
    file.frontmatter.kind === "parsed"
      ? listPathFields(file.frontmatter.doc)
      : [];

  return new Map(
    fields.flatMap(({ keys, node }) => {
      const written = String(node.value);

      if (
        isBlank(node) ||
        isScopeDescriptor({ keys, written }) ||
        hasScheme(written) ||
        EXTERNAL_TARGET.test(written)
      ) {
        return [];
      }

      const { suffix, value } = splitSuffix(written);
      const clean = decodePath(value);
      const folder = clean.startsWith("/")
        ? file.bundleDir
        : path.posix.dirname(file.filePath);
      const readings = (
        isRootRelative && !ANCHORED_PATH.test(clean)
          ? [folder, file.bundleDir]
          : [folder]
      ).map((from) => path.posix.join(from, clean).replace(/\/+$/u, ""));
      const found =
        readings.length === 1 ? undefined : readings.find(file.doesExist);

      return [
        [
          node,
          {
            kind: "path",
            readings: found === undefined ? readings : [found],
            suffix,
            written,
          },
        ] as const,
      ];
    })
  );
}

/** Read a node's value, every alias followed. */
function readValue(params: ReadValueParams): ContentValue {
  const { doc, node, paths } = params;
  const resolved = resolveAlias({ doc, node });
  const named = paths.get(resolved);

  if (named !== undefined) {
    return named;
  }

  if (isMap(resolved)) {
    return {
      entries: readEntries({ doc, node: resolved, paths }),
      kind: "map",
    };
  }

  if (isSeq(resolved) && !isBlank(resolved)) {
    return {
      items: resolved.items.map((item) =>
        readValue({ doc, node: item, paths })
      ),
      kind: "list",
    };
  }

  return isScalar(resolved) && !isBlank(resolved)
    ? {
        kind: "scalar",
        text: String(resolved.value),
        type: readKeyIdentity(resolved),
      }
    : ABSENT;
}
