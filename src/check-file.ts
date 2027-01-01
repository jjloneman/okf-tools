/*
 * A Markdown file as `okf check`'s rules see it, read once into a
 * `CheckedFile`.
 *
 * - Frontmatter is read with the parser `okf verify` uses, so `check` and
 *   `verify` read a record's values alike.
 *
 * - `check` also refuses what upstream's PyYAML refuses and the yaml package
 *   reads, such as an anchor set twice, which the edits refuse too.
 */

import { type Document, isMap, isNode, type YAMLMap } from "yaml";

import type { ContentMoves } from "./content-keys.ts";

import { findFenceProblem, splitFrontmatter } from "./frontmatter/fence.ts";
import { findParseProblem } from "./frontmatter/parse-problems.ts";
import { parseFrontmatter } from "./frontmatter/shared.ts";

/** A Markdown file in a bundle, read once for every rule. */
export type CheckedFile = {
  /**
   * The folder of the bundle that held `baseText`, which a path from a bundle's
   * root resolves against there; its own bundle's, unless it moved between two.
   *
   * @example "docs/decisions"
   */
  baseBundleDir: string;

  /**
   * Where `baseText` was on the base branch, from the repo root: its own
   * path, or the one its content moved from, which its `sources` resolve
   * against.
   *
   * @example "docs/decisions/a.md"
   */
  basePath: string;

  /**
   * Its text at the commit the branch's changes are judged against, when it
   * changed since and that commit holds it.
   *
   * @example `"---\ntype: Decision\n---\n"`
   */
  baseText: string | undefined;

  /**
   * The folder of the bundle that holds it, the deepest when bundles nest.
   *
   * @example "docs/decisions"
   */
  bundleDir: string;

  /**
   * Whether a path from the repo root names a file or folder that exists.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /**
   * Whether its first line is exactly `---`, a byte order mark and a CR
   * aside: what OKF counts as opening frontmatter.
   *
   * @example false
   */
  doesOpenWithFence: boolean;

  /**
   * Its path from the repo root, with `/` separators.
   *
   * @example "docs/decisions/a.md"
   */
  filePath: string;

  /**
   * Its frontmatter as `okf verify` reads it.
   *
   * @example `{ kind: "absent" }`
   */
  frontmatter: FrontmatterState;

  /**
   * Whether it sits directly in the bundle's folder, not in a subfolder.
   *
   * @example true
   */
  isAtBundleRoot: boolean;

  /**
   * Whether a change to a path is the branch's own: uncommitted, or a commit
   * the base branch doesn't have.
   *
   * @example `({ commit }) => commit === undefined || branch.has(commit.hash)`
   */
  isOnBranch: (change: FileChange) => boolean;

  /**
   * What OKF makes of it by its name: an `index.md`, a `log.md`, or any
   * other Markdown file.
   *
   * @example "log"
   */
  kind: FileKind;

  /**
   * Where the files it names went since `baseText`, or `undefined` when
   * nothing turns on it, as for a file whose content is the same.
   *
   * @example `{ listRenames: () => ["src/a.ts"], … }`
   */
  moves: ContentMoves | undefined;

  /**
   * The changes git knows to a path from the repo root, a file or a folder:
   * its commits, and its uncommitted changes when it has any; empty for a
   * path no record here cites.
   *
   * @example `(filePath) => changes.get(filePath) ?? []`
   */
  readChanges: (filePath: string) => readonly FileChange[];

  /**
   * Which commits to the paths a record cites aren't in the history of any
   * commit that re-stamped or signed off the record, by the record's path
   * from the repo root.
   *
   * - A commit is in that history when it's one of those commits or an
   *   ancestor of one.
   *
   * - `undefined` when git couldn't say, or for a path that isn't a record
   *   citing a path in the repo.
   *
   * @example `(filePath) => unseen.get(filePath)`
   */
  readUnseenCommits: (filePath: string) => undefined | UnseenCommits;

  /**
   * Its text, as read.
   *
   * @example `"---\ntype: Decision\n---\n"`
   */
  text: string;
};

/** A change git knows to a path: a commit, or its uncommitted changes. */
export type FileChange = {
  /**
   * When it was made, in whole seconds since the epoch: the commit's
   * committer time, or now for uncommitted changes.
   *
   * @example 1790000000
   */
  at: number;

  /**
   * The commit, or `undefined` for uncommitted changes.
   *
   * @example `{ hash: "1a2b3c4d…", shortHash: "1a2b3c4" }`
   */
  commit:
    | {
        /**
         * The full hash.
         *
         * @example "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b"
         */
        hash: string;

        /** The abbreviated hash. @example "1a2b3c4" */
        shortHash: string;
      }
    | undefined;
};

/** What OKF makes of a Markdown file by its name. */
export type FileKind = "index" | "log" | "markdown";

/**
 * A file's frontmatter as `okf verify` reads it: none, a block that can't be
 * read, or a parsed mapping.
 */
export type FrontmatterState =
  | {
      /**
       * The file has no frontmatter.
       *
       * @example "absent"
       */
      kind: "absent";
    }
  | {
      /**
       * The parsed frontmatter, every value as text.
       *
       * @example `parseFrontmatter("type: Decision\n")`
       */
      doc: Document.Parsed;

      /**
       * The block parsed as a mapping, or an empty one.
       *
       * @example "parsed"
       */
      kind: "parsed";

      /**
       * The mapping, or `undefined` for an empty block.
       *
       * @example `doc.contents`
       */
      map: undefined | YAMLMap;

      /**
       * Where the frontmatter's text starts in the file.
       *
       * @example 4
       */
      start: number;
    }
  | {
      /**
       * Whether the parser's complaint is a key given twice.
       *
       * @example false
       */
      isDuplicateKey: boolean;

      /**
       * A block was found but can't be read.
       *
       * @example "broken"
       */
      kind: "broken";

      /**
       * The line the problem is on.
       *
       * @example 3
       */
      line: number;

      /**
       * Why it can't be read, on one line.
       *
       * @example "Map keys must be unique"
       */
      reason: string;
    };

/** A commit that re-stamped or signed off a record, and where it was then. */
export type StampCommit = {
  /**
   * The commit's full hash.
   *
   * @example "5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f"
   */
  hash: string;

  /**
   * The record's path at that commit, from the repo root, which differs from
   * its path now when it moved since.
   *
   * @example "kb/a.md"
   */
  path: string;

  /** The commit's hash as git abbreviates it. @example "5e6f7a8" */
  shortHash: string;
};

/**
 * Which commits to the paths a record cites aren't in the history of any
 * commit that re-stamped or signed off the record: changed its `generated`,
 * or gained or renewed a `verified` entry.
 */
export type UnseenCommits = {
  /**
   * The re-stamp or sign-off a renamed or split source is compared with:
   * `lastSeen` in a history with no merge, else the one that has every other
   * in its history, when `HEAD`'s stamp still rests on it, or `undefined`,
   * which follows no file.
   *
   * @example `{ hash: "5e6f7a8b…", path: "kb/a.md", shortHash: "5e6f7a8" }`
   */
  comparedStamp: StampCommit | undefined;

  /**
   * Whether the record has an uncommitted re-stamp or sign-off: its stamp in
   * the working tree can be read and, against `HEAD`'s, which can be read
   * too, changes `generated` or gains or renews a `verified` entry, or no
   * commit has changed it yet and its own can be read; `HEAD`'s is at the
   * path an uncommitted move brought it from, when one did.
   *
   * @example true
   */
  hasUncommittedStamp: boolean;

  /**
   * The cited paths, from the repo root, whose text at `HEAD` differs from the
   * record's newest re-stamp or sign-off only in its layout and where its named
   * imports come from, or, for a workflow, only in action pins that stay in the
   * same major version, with no uncommitted changes, unless those don't count,
   * as for `okf verify`, so `T007` doesn't report about them.
   *
   * @example `new Set(["src/a.ts"])`
   */
  importOnlyPaths: ReadonlySet<string>;

  /**
   * The old paths in `renamedPaths`, keyed the same way, whose module git
   * renamed with a change only in its layout and where its imports come from,
   * so `T008` says so rather than "with no change".
   *
   * @example `new Set(["src/a.ts"])`
   */
  importOnlyRenames: ReadonlySet<string>;

  /**
   * The record's newest commit that re-stamped or signed it off, with its
   * path there, or `undefined` when none did.
   *
   * @example `{ hash: "5e6f7a8b…", path: "kb/a.md", shortHash: "5e6f7a8" }`
   */
  lastSeen: StampCommit | undefined;

  /**
   * The paths, from the repo root, that the record cited at its
   * `comparedStamp` and that git renamed since with no change, or, for a
   * module, with none but its layout and where its imports come from, each to
   * the path it has in the working tree, so `T008` names where it went and
   * `T007` doesn't warn about the new path; each old path is keyed by
   * `toPathKey`, and each new path is as git spells it.
   *
   * @example `new Map([["src/a.ts", "src/lib/a.ts"]])`
   */
  renamedPaths: ReadonlyMap<string, string>;

  /**
   * The full hashes of every commit that re-stamped or signed off the
   * record, newest first.
   *
   * @example `["5e6f7a8b…"]`
   */
  restamps: readonly string[];

  /**
   * The modules, from the repo root, that the record cited at its
   * `comparedStamp` and that each module in `splitPaths`, keyed by
   * `toPathKey`, now holds a declaration of, unchanged, so `T006` lets a
   * footnote follow its claim's code there.
   *
   * @example `new Map([["src/b.ts", ["src/a.ts"]]])`
   */
  splitOrigins: ReadonlyMap<string, readonly string[]>;

  /**
   * The cited modules, from the repo root, that a split moved code into or
   * out of since the record's `comparedStamp`, leaving the record citing only
   * code it cited then, so `T007` doesn't report them.
   *
   * @example `new Set(["src/a.ts", "src/b.ts"])`
   */
  splitPaths: ReadonlySet<string>;

  /**
   * The modules a split moved code to, from the repo root, by the cited
   * module it left, keyed by `toPathKey`, for one `splitPaths` leaves out,
   * so `T007` and `T008` say where the code went.
   *
   * @example `new Map([["src/a.ts", ["src/b.ts"]]])`
   */
  splitTargets: ReadonlyMap<string, readonly string[]>;

  /**
   * The commits, by full hash.
   *
   * @example `new Set(["1a2b3c4d…"])`
   */
  unseen: ReadonlySet<string>;
};

/** A byte order mark, which belongs to the file and not its first line. */
const BYTE_ORDER_MARK = "﻿";

/** Read a Markdown file once, for every rule to check. */
export function readCheckedFile(params: {
  /**
   * The file's text at the commit the branch is judged against.
   *
   * @example `"---\ntype: Decision\n---\n"`
   */
  baseText?: string | undefined;

  /**
   * The folder of the bundle that holds the file, from the repo root.
   *
   * @example "docs/decisions"
   */
  bundleDir: string;

  /**
   * Whether a path from the repo root names a file or folder that exists.
   *
   * @example `(filePath) => existsSync(path.join(repoRoot, filePath))`
   */
  doesExist: (filePath: string) => boolean;

  /** The file's path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /**
   * Whether a change to a path is the branch's own, when it differs from
   * counting only uncommitted changes.
   *
   * @example `({ commit }) => commit === undefined`
   */
  isOnBranch?: ((change: FileChange) => boolean) | undefined;

  /**
   * The changes git knows to a path from the repo root.
   *
   * @example `(filePath) => changes.get(filePath) ?? []`
   */
  readChanges?: ((filePath: string) => readonly FileChange[]) | undefined;

  /**
   * The commits to cited paths that the record's own history doesn't hold.
   *
   * @example `(filePath) => unseen.get(filePath)`
   */
  readUnseenCommits?:
    ((filePath: string) => undefined | UnseenCommits) | undefined;

  /** The file's text, as read. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): CheckedFile {
  const {
    bundleDir,
    filePath,
    isOnBranch = ({ commit }) => commit === undefined,
    readChanges = () => [],
    readUnseenCommits = () => undefined,
    text,
  } = params;
  const name = filePath.slice(filePath.lastIndexOf("/") + 1);
  const folder = filePath.includes("/")
    ? filePath.slice(0, filePath.lastIndexOf("/"))
    : ".";
  const firstLine = (
    text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text
  ).replace(/\r?\n[\s\S]*/u, "");

  return {
    ...params,
    baseBundleDir: bundleDir,
    basePath: params.filePath,
    baseText: params.baseText,
    doesOpenWithFence: firstLine === "---",
    frontmatter: readFrontmatterState({
      doesOpenWithFence: firstLine === "---",
      text,
    }),
    isAtBundleRoot: folder === bundleDir,
    isOnBranch,
    kind: readKind(name),
    moves: undefined,
    readChanges,
    readUnseenCommits,
  };
}

/**
 * Find the 1-based line of a node in a file's frontmatter, or of the opening
 * fence when it has none to point at.
 */
export function readNodeLine(params: {
  /** The file the node is in. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The parsed YAML node to find. @example doc.get("title", true) */
  node: unknown;
}): number {
  const { file, node } = params;
  const { frontmatter } = file;

  if (frontmatter.kind !== "parsed" || !isNode(node) || !node.range) {
    return 1;
  }

  return toLine({ index: frontmatter.start + node.range[0], text: file.text });
}

/**
 * Read a file's frontmatter: none, a block that can't be read, or a map.
 *
 * - A block that doesn't close counts only when the first line is exactly
 *   `---`, as OKF says frontmatter opens, so Markdown that opens with a rule
 *   or a `----` break isn't taken for broken frontmatter.
 */
function readFrontmatterState(params: {
  /** Whether the file's first line is exactly `---`. @example true */
  doesOpenWithFence: boolean;

  /** The file's whole text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): FrontmatterState {
  const { doesOpenWithFence, text } = params;
  const block = splitFrontmatter(text);

  if (block === undefined) {
    const problem = doesOpenWithFence ? findFenceProblem(text) : undefined;

    return problem === undefined
      ? { kind: "absent" }
      : { isDuplicateKey: false, kind: "broken", line: 1, reason: problem };
  }

  const doc = parseFrontmatter(block.text);
  const problem = findParseProblem({ doc, text: block.text });

  if (problem !== undefined) {
    return {
      isDuplicateKey: problem.isDuplicateKey,
      kind: "broken",
      line: toLine({ index: block.start + problem.index, text }),
      reason: problem.reason,
    };
  }

  const { contents } = doc;

  if (contents !== null && !isMap(contents)) {
    return {
      isDuplicateKey: false,
      kind: "broken",
      line: toLine({ index: block.start, text }),
      reason: "it isn't a mapping of keys to values",
    };
  }

  return {
    doc,
    kind: "parsed",
    map: contents ?? undefined,
    start: block.start,
  };
}

/** Name what OKF makes of a Markdown file by its name. */
function readKind(name: string): FileKind {
  if (name === "index.md") {
    return "index";
  }

  return name === "log.md" ? "log" : "markdown";
}

/** Find the 1-based line a position in a text is on. */
function toLine(params: {
  /** The position, as an offset into the text. @example 12 */
  index: number;

  /** The text the position is in. @example `"a\nb\nc"` */
  text: string;
}): number {
  const { index, text } = params;

  return text.slice(0, index).split("\n").length;
}
