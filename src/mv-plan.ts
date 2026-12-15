/*
 * The pure plan of `okf mv`'s link rewrites: each link and path field in one
 * file that names the moved record, or that the moved record holds, rewritten
 * by position to name the same file from where each file will be.
 *
 * - A link is an inline link or image, or a link reference definition, in
 *   the code-masked body, as `okf migrate` finds them.
 *
 * - A path field is each one `listPathFields` finds in the frontmatter.
 */

import path from "node:path";

import { splitFrontmatter } from "./frontmatter/fence.ts";
import { parseFrontmatter } from "./frontmatter/shared.ts";
import { doesNamePath } from "./index-item.ts";
import { findLinkedTarget } from "./index-read.ts";
import { maskCode } from "./markdown-code.ts";
import {
  decodePath,
  encodePath,
  findBodyStart,
  hasScheme,
  splitSuffix,
} from "./markdown.ts";
import {
  ANCHORS_REFUSAL,
  applyEdits,
  checkFrontmatter,
  type Edit,
  hasAnchors,
  type IntendedChange,
} from "./migrate-edits.ts";
import {
  isScopeDescriptor,
  listPathFields,
  listTargets,
  writeScalar,
} from "./migrate-paths.ts";

/** One rewrite in a file's text, with the line it's on. */
export type MoveEdit = {
  /**
   * The line the rewrite is on, counted from 1.
   *
   * @example 12
   */
  line: number;
} & Edit;

/** What a file's plan came to: its rewrites, or why it can't be rewritten. */
export type MovePlan =
  | {
      /**
       * It can't be rewritten.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not, naming the file.
       *
       * @example "docs/decisions/a.md: superseded_by is a block scalar; …"
       */
      reason: string;
    }
  | {
      /**
       * The rewrites, in any order, none overlapping another.
       *
       * @example `[{ end: 40, line: 9, start: 36, text: "b.md" }]`
       */
      edits: MoveEdit[];

      /**
       * It can be rewritten.
       *
       * @example true
       */
      isOk: true;
    };

/** What `planMoveEdits` needs: the file, its bundle, and the move. */
export type PlanMoveParams = {
  /**
   * The file's bundle folder, from the repo root, which a path with a leading
   * `/` names from; `undefined` for a file in no bundle, whose such paths are
   * left alone.
   *
   * @example "docs/decisions"
   */
  bundleDir: string | undefined;

  /**
   * The file's path from the repo root, before the move.
   *
   * @example "docs/decisions/b.md"
   */
  filePath: string;

  /**
   * The moved record's path from the repo root, before the move.
   *
   * @example "docs/decisions/a.md"
   */
  from: string;

  /**
   * Whether the disk finds a path from the repo root, spelled as given, as
   * the moved record's own file, so a link spelling it in another Unicode
   * form names the record only where it does.
   *
   * @example `makeSameFileProbe({ filePath: from, repoRoot })`
   */
  isRecordFile: (filePath: string) => boolean;

  /**
   * Whether to leave a list line's link to the moved record as it is, for
   * the index that will no longer list it, so syncing that index drops the
   * line rather than keep it beside the new index's.
   *
   * @example false
   */
  shouldKeepRecordLine: boolean;

  /**
   * The file's text.
   *
   * @example `"---\ntype: Decision\n---\n\nSee [A](a.md).\n"`
   */
  text: string;

  /**
   * The moved record's path from the repo root, after the move.
   *
   * @example "docs/decisions/sub/a.md"
   */
  to: string;
};

/**
 * Plan the rewrites of one file's body links for a move, as `planMoveEdits`
 * does; unlike a path field, a body link never refuses the file.
 *
 * - `okf mv` runs it again over an index the sync has left, rewriting each
 *   line to the old path the sync kept, such as one with a note under it.
 */
export function planBodyEdits(params: PlanMoveParams): MoveEdit[] {
  const { shouldKeepRecordLine, text } = params;
  const edits: MoveEdit[] = [];
  const bodyStart = findBodyStart(text);
  const masked = maskCode(text.slice(bodyStart));
  const keptStarts = shouldKeepRecordLine
    ? listRecordLineStarts(masked)
    : new Set<number>();

  for (const { start, target } of listTargets({
    body: text.slice(bodyStart),
    masked,
  })) {
    const isAngled = target.startsWith("<");
    const inner = isAngled ? target.slice(1, -1) : target;
    const rewritten = retarget({ ...params, isAngled, written: inner });

    if (
      rewritten === undefined ||
      (keptStarts.has(start) && rewritten.doesNameRecord)
    ) {
      continue;
    }

    edits.push({
      end: bodyStart + start + target.length,
      line: countLine({ index: bodyStart + start, text }),
      start: bodyStart + start,
      text: isAngled ? `<${rewritten.text}>` : rewritten.text,
    });
  }

  return edits;
}

/**
 * Plan one file's rewrites for a move: each link and path field that names
 * the moved record, and, in the moved record, each that names another file
 * from a folder it's leaving.
 *
 * - A path with a leading `/` stays from the bundle root, and a relative one
 *   stays relative; a `#fragment` or `?query`, angle brackets, a leading
 *   `./`, and a trailing `/` are kept.
 *
 * - A URL, a bare fragment, a path that climbs out of the repo, and a path
 *   field with whitespace, a scope descriptor, are left alone.
 *
 * - A path spelling the record in another Unicode form names it only where
 *   `isRecordFile` finds that spelling as the record's file, as macOS does.
 *
 * - A path field in a block scalar, or frontmatter with an anchor or alias,
 *   refuses the file when a field in it needs rewriting.
 */
export function planMoveEdits(params: PlanMoveParams): MovePlan {
  const { filePath, text } = params;
  const edits: MoveEdit[] = [];
  const block = splitFrontmatter(text);

  if (block !== undefined) {
    const doc = parseFrontmatter(block.text);
    const intended: IntendedChange[] = [];
    const fieldEdits: MoveEdit[] = [];

    for (const { keys, node } of listPathFields(doc)) {
      const isBlock =
        node.type === "BLOCK_FOLDED" || node.type === "BLOCK_LITERAL";

      // A block scalar's value ends in a line break, which isn't part of
      // the path it may hold.
      const written = isBlock ? String(node.value).trim() : String(node.value);
      const rewritten = isScopeDescriptor({ keys, written })
        ? undefined
        : retarget({ ...params, written })?.text;

      if (rewritten === undefined) {
        continue;
      }

      const label = keys.join(".");

      if (isBlock) {
        return {
          isOk: false,
          reason: `${filePath}: ${label} is a block scalar, which okf mv doesn't rewrite; change it to ${JSON.stringify(rewritten)} by hand, or move the record by hand`,
        };
      }

      const [start, end] = node.range;

      fieldEdits.push({
        end: block.start + end,
        line: countLine({ index: block.start + start, text }),
        start: block.start + start,
        text: writeScalar({ type: node.type, value: rewritten }),
      });

      intended.push({ keys, value: rewritten });
    }

    if (fieldEdits.length > 0) {
      const problem = hasAnchors(doc)
        ? ANCHORS_REFUSAL.replace("okf migrate", "okf mv")
        : checkFrontmatter({
            after: applyEdits({ edits: fieldEdits, text }),
            before: text,
            intended,
          });

      if (problem !== undefined) {
        return { isOk: false, reason: `${filePath}: ${problem}` };
      }

      edits.push(...fieldEdits);
    }
  }

  return { edits: [...edits, ...planBodyEdits(params)], isOk: true };
}

/** The line a place in a text is on, counted from 1. */
function countLine(params: {
  /** Where in the text, counted from 0. @example 36 */
  index: number;

  /** The text. @example `"---\ntype: Decision\n---\n\nSee [A](a.md).\n"` */
  text: string;
}): number {
  const { index, text } = params;

  return text.slice(0, index).split("\n").length;
}

/**
 * List where each list line's first link target starts in a masked body, as
 * `index-read.ts` reads a record line.
 */
function listRecordLineStarts(masked: string): Set<number> {
  const starts = new Set<number>();
  let lineStart = 0;

  for (const content of masked.split("\n")) {
    const start = findLinkedTarget(content);

    if (start !== undefined) {
      starts.add(lineStart + start);
    }

    lineStart += content.length + 1;
  }

  return starts;
}

/**
 * The relative path from one path from the repo root to another, either of
 * which may climb out of the repo, as `path.posix.relative` gives it inside.
 */
function relateInRepo(params: {
  /** The folder to start from. @example "docs/decisions/sub" */
  from: string;

  /** The path to reach. @example "../x.md" */
  to: string;
}): string {
  const { from, to } = params;

  // Both sit under a folder deep enough for every leading `..`, so none is
  // lost at the file system's root.
  const climbs = to.split("/").filter((name) => name === "..").length;
  const root = `/${"_/".repeat(climbs)}`;

  return path.posix.relative(
    path.posix.join(root, from),
    path.posix.join(root, to)
  );
}

/**
 * Resolve a link or path field as written to a path from the repo root, or
 * `undefined` when it names no path: a URL, a bare fragment, or one from the
 * bundle root outside a bundle.
 *
 * - A path that climbs out of the repo keeps its leading `..`, so a moved
 *   record's link to it can name the same place from its new folder.
 */
function resolveWritten(
  params: {
    /**
     * The link or path field as written, outside any `<…>`.
     *
     * @example "a.md"
     */
    written: string;
  } & Pick<PlanMoveParams, "bundleDir" | "filePath">
):
  | {
      /**
       * The folder it's read from: the bundle root for a path with a leading
       * `/`, or the file's own folder.
       *
       * @example "docs/decisions"
       */
      base: string;

      /**
       * The path it names, from the repo root.
       *
       * @example "docs/decisions/a.md"
       */
      resolved: string;
    }
  | undefined {
  const { bundleDir, filePath, written } = params;
  const { value } = splitSuffix(written);

  if (
    value === "" ||
    hasScheme(value) ||
    value.startsWith("//") ||
    written.startsWith("#")
  ) {
    return undefined;
  }

  const clean = decodePath(value);
  let base = path.posix.dirname(filePath);

  if (clean.startsWith("/")) {
    if (bundleDir === undefined) {
      return undefined;
    }

    base = bundleDir;
  }

  // `.` is the repo root itself, which a moved record's link may name.
  return { base, resolved: path.posix.join(base, clean).replace(/\/+$/u, "") };
}

/**
 * Write a link or path field anew for the move, or `undefined` when it stays
 * as it is.
 */
function retarget(
  params: {
    /** Whether the target sits in `<…>`. @example false */
    isAngled?: boolean;

    /**
     * The link or path field as written, outside any `<…>`.
     *
     * @example "a.md"
     */
    written: string;
  } & Omit<PlanMoveParams, "shouldKeepRecordLine" | "text">
):
  | {
      /**
       * Whether it names the moved record, rather than another file the
       * moved record links to from a folder it's leaving.
       *
       * @example true
       */
      doesNameRecord: boolean;

      /** It, written anew. @example "sub/a.md" */
      text: string;
    }
  | undefined {
  const {
    filePath,
    from,
    isAngled = false,
    isRecordFile,
    to,
    written,
  } = params;
  const read = resolveWritten(params);

  if (read === undefined) {
    return undefined;
  }

  const { base, resolved } = read;
  const { suffix, value } = splitSuffix(written);
  const clean = decodePath(value);
  const isFromRoot = clean.startsWith("/");
  const doesChangeFolder =
    filePath === from && path.posix.dirname(from) !== path.posix.dirname(to);
  const doesNameRecord = doesNamePath({
    doesFind: isRecordFile,
    filePath: from,
    linkedPath: resolved,
  });

  // Any other link names the same file after the move, so it stays as
  // written, normalized or not.
  if (!doesNameRecord && (isFromRoot || !doesChangeFolder)) {
    return undefined;
  }

  const target = doesNameRecord ? to : resolved;
  const newFolder = path.posix.dirname(filePath === from ? to : filePath);
  const isFolder = clean.endsWith("/");
  let rewritten: string;

  if (isFromRoot) {
    rewritten = `/${path.posix.relative(base, target)}`;
  } else {
    const relative = relateInRepo({ from: newFolder, to: target }) || ".";

    rewritten =
      clean.startsWith("./") && relative !== "." && !relative.startsWith("../")
        ? `./${relative}`
        : relative;
  }

  if (isFolder && !rewritten.endsWith("/")) {
    rewritten = `${rewritten}/`;
  }

  return rewritten === clean
    ? undefined
    : {
        doesNameRecord,
        text: `${encodePath({ isAngled, value: rewritten })}${suffix}`,
      };
}
