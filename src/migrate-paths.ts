/*
 * How `okf migrate` reads a record's bare paths under v0.2's rule and v0.3's,
 * and plans the rewrite of a path field that names a file only from the
 * bundle root.
 *
 * - `planRecord`, in `migrate-plan.ts`, rewrites the Markdown links, with
 *   `listTargets` and `resolveBare` from here, and `markdown.ts`'s
 *   `splitSuffix`.
 *
 * - Every caller leaves out a record at the bundle root, where a bare path
 *   reads the same under both rules, so `fileDir` is never `""`.
 */

import path from "node:path";
import {
  type Document,
  isMap,
  isScalar,
  isSeq,
  parse,
  type Scalar,
} from "yaml";

import type { Edit, IntendedChange } from "./migrate-edits.ts";
import type {
  MigrateNote,
  PlanBundleParams,
  PlannedFile,
} from "./migrate-plan.ts";

import { isPlaced, type Placed } from "./frontmatter/shared.ts";
import {
  type BlockLine,
  findLines,
  readBlockLines,
} from "./markdown-blocks.ts";
import { decodePath, hasScheme, splitSuffix } from "./markdown.ts";
import { findReferenceTargets } from "./spec-readers.ts";

/** Where a frontmatter path field sits: its keys from the top, and its node. */
export type PathField = {
  /**
   * Its keys and list positions from the top of the frontmatter.
   *
   * @example `["sources", 0, "resource"]`
   */
  keys: (number | string)[];

  /**
   * Its node.
   *
   * @example `doc.getIn(["sources", 0, "resource"], true)`
   */
  node: Placed<Scalar>;
};

/** How a bare path reads under v0.2's bundle-root rule and v0.3's own. */
export type Resolution =
  | {
      /**
       * It names a file from its own folder, or reads the same under both
       * rules: nothing to change.
       *
       * @example "same"
       */
      kind: "same";
    }
  | {
      /**
       * It names a file only from the bundle root: rewrite it to `value`.
       *
       * @example "rewrite"
       */
      kind: "rewrite";

      /**
       * The relative path that names the same file from its own folder.
       *
       * @example "../b.md"
       */
      value: string;
    }
  | {
      /**
       * It names no file under either rule.
       *
       * @example "unresolved"
       */
      kind: "unresolved";
    }
  | {
      /**
       * The file it names from its own file's folder, from the repo root.
       *
       * @example "docs/decisions/a/b.md"
       */
      fromFile: string;

      /**
       * The file it names from the bundle root, from the repo root.
       *
       * @example "docs/decisions/b.md"
       */
      fromRoot: string;

      /**
       * It names two different files: one from the root, one from the file.
       *
       * @example "ambiguous"
       */
      kind: "ambiguous";
    };

/** A Markdown link's target, by position in the masked body. */
export type TargetMatch = {
  /**
   * Where the target starts in the body.
   *
   * @example 12
   */
  start: number;

  /**
   * The target as written, angle brackets included.
   *
   * @example `"<a b.md>"`
   */
  target: string;
};

/** The top-level path fields a concept may hold (v0.3 §6.2). */
const TOP_PATH_KEYS = ["computation", "resource", "superseded_by"] as const;

/** The mappings whose `resource` is a path field (v0.3 §10). */
const RESOURCE_HOLDERS = ["attester", "executor"] as const;

/**
 * An inline link or image's target, after `](`: angle-bracketed, or a run
 * with balanced parentheses one deep.
 */
const INLINE_TARGET =
  /(?<=(?<!\\)\]\([\t ]*)(?:<[^<>\n]*>|[^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*)/gu;

/** A plain YAML scalar a rewritten path can stay as, with no quoting. */
const PLAIN_PATH = /^[\w%+./~][\w%+./=@~-]*$/u;

/**
 * Whether a path field's value is a scope descriptor, not a path: only a
 * `sources[].resource` can be one (§6.2), and one holds whitespace (§5.1).
 */
export function isScopeDescriptor(params: {
  /** The field's keys from the top. @example `["sources", 0, "resource"]` */
  keys: readonly (number | string)[];

  /** The value as written. @example "the orders table" */
  written: string;
}): boolean {
  const { keys, written } = params;

  return keys[0] === "sources" && /\s/u.test(written);
}

/** List a record's path fields that hold a single text value. */
export function listPathFields(doc: Document): PathField[] {
  const fields: PathField[] = [];
  const add = (keys: (number | string)[]): void => {
    const node = doc.getIn(keys, true);

    if (isScalar(node) && isPlaced(node) && typeof node.value === "string") {
      fields.push({ keys, node });
    }
  };

  for (const key of TOP_PATH_KEYS) {
    add([key]);
  }

  const sources = doc.get("sources", true);

  if (isSeq(sources)) {
    for (const [index, item] of sources.items.entries()) {
      if (isMap(item)) {
        add(["sources", index, "resource"]);
      }
    }
  } else if (isMap(sources)) {
    add(["sources", "resource"]);
  }

  for (const holder of RESOURCE_HOLDERS) {
    if (isMap(doc.get(holder, true))) {
      add([holder, "resource"]);
    }
  }

  return fields;
}

/**
 * Find every link target in a body, inline or a reference, as CommonMark
 * reads one, which `okf mv` and `okf migrate` rewrite and `isTrivialEdit`
 * drops.
 *
 * - None on a line of indented code (§4.4), which `maskCode` doesn't blank.
 *
 * - A reference's only where its definition starts a block, since one
 *   can't interrupt a paragraph (§4.7).
 */
export function listTargets(params: {
  /** The body as written. @example "See [a](a.md)." */
  body: string;

  /** The same body with its code blanked out. @example "See [a](a.md)." */
  masked: string;
}): TargetMatch[] {
  const { body, masked } = params;
  const lines = readBlockLines(body);

  // Each list comes in order, as `findLines` needs it.
  const keep = (
    targets: TargetMatch[],
    isKept: (line: BlockLine | undefined) => boolean
  ): TargetMatch[] => {
    const found = findLines({
      lines,
      offsets: targets.map(({ start }) => start),
    });

    return targets.filter((_target, index) => isKept(found[index]));
  };

  return [
    ...keep(
      [...masked.matchAll(INLINE_TARGET)].map((match) => ({
        start: match.index,
        target: match[0],
      })),
      (line) => line?.codeIndent === undefined
    ),
    ...keep(
      findReferenceTargets(masked),
      (line) => line?.startsDefinition === true
    ),
  ];
}

/**
 * Plan a record's path fields: rewrite each that names a file only from the
 * bundle root, and report one that's ambiguous or names nothing.
 *
 * - Never called for a record at the bundle root, which `planRecord` returns
 *   before.
 */
export function planPathFields(
  params: {
    /**
     * Where the record's frontmatter sits in its text.
     *
     * @example `{ start: 4 }`
     */
    block: {
      /** Where the frontmatter's text starts in the file. @example 4 */
      start: number;
    };

    /**
     * The record's frontmatter, parsed.
     *
     * @example `parseFrontmatter("type: Decision\n")`
     */
    doc: Document;

    /**
     * The record being planned.
     *
     * @example `{ filePath: "docs/decisions/a/b.md", text: "---\n…" }`
     */
    file: PlannedFile;

    /** The record's folder, relative to the bundle root. @example "metrics" */
    fileDir: string;
  } & PlanBundleParams
): {
  /**
   * The rewrites of the path fields, by position.
   *
   * @example `[{ end: 24, start: 14, text: "../b.md" }]`
   */
  edits: Edit[];

  /**
   * The values the edits set, for the meaning check.
   *
   * @example `[{ keys: ["sources", 0, "resource"], value: "../b.md" }]`
   */
  intended: IntendedChange[];

  /**
   * What the fields report, such as an ambiguous or dangling path.
   *
   * @example `[{ filePath: "docs/a/b.md", level: "check", message: "…" }]`
   */
  notes: MigrateNote[];
} {
  const { block, bundleDir, doc, doesExist, file, fileDir } = params;
  const { filePath } = file;
  const edits: Edit[] = [];
  const intended: IntendedChange[] = [];
  const notes: MigrateNote[] = [];

  for (const { keys, node } of listPathFields(doc)) {
    const written = String(node.value);
    const { suffix, value } = splitSuffix(written);
    const resolution = resolveBare({ bundleDir, doesExist, fileDir, value });
    const [start, end] = node.range;
    const label = `${keys.join(".")} ${JSON.stringify(written)}`;

    if (resolution.kind === "rewrite") {
      const rewritten = `${resolution.value}${suffix}`;

      if (node.type === "BLOCK_FOLDED" || node.type === "BLOCK_LITERAL") {
        notes.push({
          filePath,
          level: "blocked",
          message: `${label} names a file only from the bundle root, in a block scalar okf migrate doesn't rewrite; change it to ${JSON.stringify(rewritten)} by hand`,
        });

        continue;
      }

      edits.push({
        end: block.start + end,
        start: block.start + start,
        text: writeScalar({ type: node.type, value: rewritten }),
      });

      intended.push({ keys, value: rewritten });
    } else if (resolution.kind === "ambiguous") {
      notes.push({
        filePath,
        level: "blocked",
        message: describeAmbiguity({ label, resolution }),
      });
    } else if (
      resolution.kind === "unresolved" &&
      !isScopeDescriptor({ keys, written })
    ) {
      notes.push({
        filePath,
        level: "check",
        message: `${label} names no file under either rule`,
      });
    }
  }

  return { edits, intended, notes };
}

/**
 * Read a path as v0.2 bundles wrote it, from the bundle root, and as v0.3
 * reads it, from its own file's folder.
 *
 * - Only a bare path counts: a URL, a `/` path, a fragment, or one that
 *   opens with `./` or `../` reads the same under both rules.
 *
 * - A path that climbs out of the bundle names no file in it.
 *
 * - Never called for a file at the bundle root, which `planRecord` returns
 *   before.
 */
export function resolveBare(params: {
  /** The bundle's folder, from the repo root. @example "docs/decisions" */
  bundleDir: string;

  /**
   * Whether a path from the repo root names a file or folder on disk.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /** The file's folder, relative to the bundle root. @example "metrics" */
  fileDir: string;

  /**
   * The path as written, with no `#fragment` or `?query`.
   *
   * @example "metrics/margin.md"
   */
  value: string;
}): Resolution {
  const { bundleDir, doesExist, fileDir, value } = params;

  if (
    value === "" ||
    value === "." ||
    value.startsWith("/") ||
    value.startsWith("./") ||
    value.startsWith("../") ||
    hasScheme(value)
  ) {
    return { kind: "same" };
  }

  // `fileDir` is never the bundle root here, so the two always differ.
  const fromRoot = path.posix.normalize(value);
  const fromFile = path.posix.normalize(path.posix.join(fileDir, value));

  const exists = (bundlePath: string): boolean =>
    bundlePath !== ".." &&
    !bundlePath.startsWith("../") &&
    doesExist(path.posix.join(bundleDir, decodePath(bundlePath)));
  const isFromRoot = exists(fromRoot);
  const isFromFile = exists(fromFile);

  if (isFromRoot && isFromFile) {
    return {
      fromFile: path.posix.join(bundleDir, fromFile),
      fromRoot: path.posix.join(bundleDir, fromRoot),
      kind: "ambiguous",
    };
  }

  if (isFromRoot) {
    const relative = path.posix.relative(fileDir, fromRoot) || ".";

    return {
      kind: "rewrite",
      value:
        value.endsWith("/") && !relative.endsWith("/")
          ? `${relative}/`
          : relative,
    };
  }

  return isFromFile ? { kind: "same" } : { kind: "unresolved" };
}

/**
 * Write a path as a YAML scalar in the style it was written in, quoting a
 * plain one that would no longer read back as plain text.
 */
export function writeScalar(params: {
  /**
   * How the path was written, which the result keeps.
   *
   * @example "QUOTE_DOUBLE"
   */
  type: Scalar["type"];

  /** The path to write. @example "../metrics/margin.md" */
  value: string;
}): string {
  const { type, value } = params;

  if (type === "QUOTE_SINGLE") {
    return `'${value.replaceAll("'", "''")}'`;
  }

  // A plain path such as `null` or `1.5` reads as something other than text
  // under YAML's core schema, which most readers use.
  return type === "QUOTE_DOUBLE" ||
    !PLAIN_PATH.test(value) ||
    parse(value) !== value
    ? JSON.stringify(value)
    : value;
}

/** Describe a path that names different files under the two rules. */
function describeAmbiguity(params: {
  /**
   * The path field and its value, as the note names them.
   *
   * @example `sources.0.resource "metrics/margin.md"`
   */
  label: string;

  /**
   * The finding that the path names a different file under each rule.
   *
   * @example `{ fromFile: "docs/a/b.md", fromRoot: "docs/b.md", … }`
   */
  resolution: Extract<
    Resolution,
    {
      /**
       * Which resolution this is; `"ambiguous"` picks the ambiguous one.
       *
       * @example "ambiguous"
       */
      kind: "ambiguous";
    }
  >;
}): string {
  const { label, resolution } = params;

  return `${label} names ${resolution.fromRoot} from the bundle root but ${resolution.fromFile} from its own folder; point it at one by hand`;
}
