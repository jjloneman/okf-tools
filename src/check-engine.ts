/*
 * The engine `okf check` runs its rules on: each file read once into a
 * `CheckedFile`, every rule run over it, and the findings gathered into a
 * report.
 *
 * - A rule is pure: it gets a file or a bundle and returns what it found, so
 *   a later rule set adds rules to a list without touching the engine.
 *
 * - Frontmatter is read with the parser `okf verify` uses, so `check` and
 *   `verify` read a record's values alike.
 *
 * - `check` also refuses what upstream's PyYAML refuses and the yaml package
 *   reads, such as an anchor set twice, which the edits refuse too.
 */

import {
  CST,
  type Document,
  isMap,
  isNode,
  Parser,
  type YAMLError,
  type YAMLMap,
} from "yaml";

import type { DraftFacts } from "./draft-facts.ts";
import type { SourceChangeFacts } from "./source-facts.ts";

import { findBuildProblem } from "./frontmatter/build-problems.ts";
import { findFenceProblem, splitFrontmatter } from "./frontmatter/fence.ts";
import {
  describeRepeatedAnchor,
  describeUnresolvedAlias,
  findRepeatedAnchor,
  findUnresolvedAlias,
  isPlaced,
  parseFrontmatter,
} from "./frontmatter/shared.ts";

/** What a bundle-wide rule found, with the file it's about. */
export type BundleHit = {
  /**
   * The file's path from the repo root, which may not exist.
   *
   * @example "docs/decisions/index.md"
   */
  path: string;
} & RuleHit;

/** A bundle as the bundle-wide rules see it: its folder and its files. */
export type CheckedBundle = {
  /**
   * The bundle's folder from the repo root, with `/` separators.
   *
   * @example "docs/decisions"
   */
  bundleDir: string;

  /**
   * Every Markdown file the bundle holds, in path order.
   *
   * @example `[{ filePath: "docs/decisions/index.md", … }]`
   */
  files: readonly CheckedFile[];
};

/** A Markdown file in a bundle, read once for every rule. */
export type CheckedFile = {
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

/** A finding as `okf check` reports it. */
export type CheckFinding = {
  /**
   * The rule's code, as upstream's `validate.py` numbers it.
   *
   * @example "E005"
   */
  code: string;

  /**
   * Why a draft signed off before needs signing off again, on `T001` alone.
   *
   * @example `{ changedAt: "2026-10-03T09:00:00Z", … }`
   */
  draft?: DraftFacts;

  /**
   * The 1-based line it's on, or `null` when it's about a file that isn't
   * there.
   *
   * @example 3
   */
  line: null | number;

  /**
   * What's wrong, naming the spec section.
   *
   * @example "a log.md date heading must be YYYY-MM-DD (§9); found \"May 1\""
   */
  message: string;

  /**
   * The file's path from the repo root.
   *
   * @example "docs/decisions/log.md"
   */
  path: string;

  /**
   * The rule's name.
   *
   * @example "log-date-heading"
   */
  rule: string;

  /**
   * How much it matters: an `error` fails the run.
   *
   * @example "error"
   */
  severity: CheckSeverity;

  /**
   * The commit that changed the cited file and the sign-off it came after,
   * on a `T007` for a committed change alone.
   *
   * @example `{ commit: "1a2b…", signedOffBy: "human:jjloneman", … }`
   */
  sourceChange?: SourceChangeFacts;

  /**
   * The cited sources its message names, in the order it names them, when
   * it names any.
   *
   * @example `[{ path: "src/check.ts", resource: "../../src/check.ts" }]`
   */
  sources?: readonly FindingSource[];
};

/**
 * What `okf check --format json` prints.
 *
 * - The shape is public: a change to it bumps `schemaVersion`.
 */
export type CheckReport = {
  /**
   * How many findings there are at each severity.
   *
   * @example `{ error: 1, info: 0, warning: 2 }`
   */
  counts: Record<CheckSeverity, number>;

  /**
   * How many Markdown files were checked.
   *
   * @example 12
   */
  filesChecked: number;

  /**
   * Every finding, by bundle, then path, then line.
   *
   * @example `[{ code: "E005", line: 3, … }]`
   */
  findings: CheckFinding[];

  /**
   * The version of this shape.
   *
   * @example 1
   */
  schemaVersion: typeof CHECK_SCHEMA_VERSION;

  /**
   * The files that couldn't be read, so weren't checked, and why.
   *
   * @example `[{ path: "docs/decisions/b.md", reason: "…" }]`
   */
  skipped: CheckSkipped[];
};

/**
 * One rule: its code, name and severity, and what it checks, a file at a
 * time or a whole bundle.
 */
export type CheckRule = {
  /**
   * Check a whole bundle, for what no single file shows, such as a missing
   * root `index.md`.
   *
   * @example `(bundle) => []`
   */
  checkBundle?: (bundle: CheckedBundle) => BundleHit[];

  /**
   * Check one file.
   *
   * @example `(file) => []`
   */
  checkFile?: (file: CheckedFile) => RuleHit[];

  /**
   * Its code, as upstream's `validate.py` numbers it: `E` for an error, `W`
   * for a warning, `I` for information.
   *
   * @example "E005"
   */
  code: string;

  /**
   * Its name, in kebab-case.
   *
   * @example "log-date-heading"
   */
  name: string;

  /**
   * How much a finding matters.
   *
   * @example "error"
   */
  severity: CheckSeverity;
};

/**
 * How much a finding matters: an `error` breaks the bundle's conformance
 * with OKF and fails the run; a `warning` is a value OKF's other sections
 * advise against; `info` needs no fix.
 */
export type CheckSeverity = (typeof CHECK_SEVERITIES)[number];

/** A file `okf check` couldn't read, and why. */
export type CheckSkipped = {
  /**
   * Its path from the repo root.
   *
   * @example "docs/decisions/b.md"
   */
  path: string;

  /**
   * Why it couldn't be read, naming the path.
   *
   * @example "docs/decisions/b.md can't be read: EACCES: permission denied"
   */
  reason: string;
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

/** A cited source a finding's message names. */
export type FindingSource = {
  /** The path it resolves to, from the repo root. @example "src/check.ts" */
  path: string;

  /**
   * Its `resource`, as the record writes it and the message names it.
   *
   * @example "../../src/check.ts"
   */
  resource: string;
};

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

/** What a rule found: a line and a message; the engine adds the rest. */
export type RuleHit = {
  /**
   * Why a draft signed off before needs signing off again, as `T001` adds.
   *
   * @example `{ changedAt: "2026-10-03T09:00:00Z", … }`
   */
  draft?: DraftFacts;

  /**
   * The 1-based line, or `null` for a file that isn't there.
   *
   * @example 3
   */
  line: null | number;

  /**
   * What's wrong, naming the spec section.
   *
   * @example "log.md has no frontmatter (§9)"
   */
  message: string;

  /**
   * The commit that changed a cited file and the sign-off it came after, as
   * `T007` adds for a committed change.
   *
   * @example `{ commit: "1a2b…", signedOffBy: "human:jjloneman", … }`
   */
  sourceChange?: SourceChangeFacts;

  /**
   * The cited sources the message names, when it names any.
   *
   * @example `[{ path: "src/check.ts", resource: "../../src/check.ts" }]`
   */
  sources?: readonly FindingSource[];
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
   * its path now when git renamed it since with no change.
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
   * Whether the record has an uncommitted re-stamp or sign-off: its stamp in
   * the working tree can be read and, against `HEAD`'s, which can be read
   * too, changes `generated` or gains or renews a `verified` entry, or no
   * commit has changed it yet and its own can be read; `HEAD`'s is at the
   * path git's index renamed it from with no change, when it did.
   *
   * @example true
   */
  hasUncommittedStamp: boolean;

  /**
   * The cited paths, from the repo root, whose text at `HEAD` differs from the
   * record's newest re-stamp or sign-off only in its layout and where its named
   * imports come from, with no uncommitted changes, so `T007` doesn't report
   * about them.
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
   * The paths, from the repo root, that the record cited at its newest re-stamp
   * or sign-off and that git renamed since with no change, or, for a module,
   * with none but its layout and where its imports come from, each to the path
   * it has in the working tree, so `T008` names where it went and `T007`
   * doesn't warn about the new path; each old path is keyed by `toPathKey`, and
   * each new path is as git spells it.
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
   * The commits, by full hash.
   *
   * @example `new Set(["1a2b3c4d…"])`
   */
  unseen: ReadonlySet<string>;
};

/** What stops a frontmatter block loading, and where in it. */
type ParseProblem = {
  /**
   * The position in the block it starts at.
   *
   * @example 16
   */
  index: number;

  /**
   * Whether it's a key given twice, which `E007` reports.
   *
   * @example false
   */
  isDuplicateKey: boolean;

  /**
   * Why the block can't be read, on one line.
   *
   * @example "the anchor `&t` is set a second time"
   */
  reason: string;
};

/** The version of the JSON report's shape. */
export const CHECK_SCHEMA_VERSION = 4;

/** The severities, from most to least serious. */
export const CHECK_SEVERITIES = ["error", "warning", "info"] as const;

/** A byte order mark, which belongs to the file and not its first line. */
const BYTE_ORDER_MARK = "﻿";

/**
 * The yaml package's code for a key given twice in one mapping, left to
 * `findBuildProblem`, which follows alias keys and PyYAML's order.
 */
const DUPLICATE_KEY = "DUPLICATE_KEY";

/** Run every rule over the bundles, and gather the findings into a report. */
export function buildCheckReport(params: {
  /**
   * The bundles, each with its files, in the order they're configured.
   *
   * @example `[{ bundleDir: "docs/decisions", files: [] }]`
   */
  bundles: readonly CheckedBundle[];

  /**
   * Whether a file is one to report on; every file is, unless given.
   *
   * - A bundle-wide rule still sees every file, so only its findings are
   *   narrowed.
   *
   * @example `(filePath) => changed.has(filePath)`
   */
  isInScope?: ((filePath: string) => boolean) | undefined;

  /**
   * The rules to run.
   *
   * @example `SPEC_RULES`
   */
  rules: readonly CheckRule[];

  /**
   * The files that couldn't be read.
   *
   * @example `[]`
   */
  skipped: readonly CheckSkipped[];
}): CheckReport {
  const { bundles, isInScope = () => true, rules, skipped } = params;
  const findings: CheckFinding[] = [];
  let filesChecked = 0;

  for (const bundle of bundles) {
    const found: CheckFinding[] = [];
    const files = bundle.files.filter((file) => isInScope(file.filePath));

    filesChecked += files.length;

    for (const rule of rules) {
      const named = {
        code: rule.code,
        rule: rule.name,
        severity: rule.severity,
      };

      for (const hit of rule.checkBundle?.(bundle) ?? []) {
        if (isInScope(hit.path)) {
          found.push({ ...named, ...hit });
        }
      }

      for (const file of files) {
        for (const hit of rule.checkFile?.(file) ?? []) {
          found.push({ ...named, ...hit, path: file.filePath });
        }
      }
    }

    findings.push(...found.sort(compareFindings));
  }

  return {
    counts: {
      error: countSeverity({ findings, severity: "error" }),
      info: countSeverity({ findings, severity: "info" }),
      warning: countSeverity({ findings, severity: "warning" }),
    },
    filesChecked,
    findings,
    schemaVersion: CHECK_SCHEMA_VERSION,
    skipped: [...skipped],
  };
}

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
    baseText: params.baseText,
    doesOpenWithFence: firstLine === "---",
    frontmatter: readFrontmatterState({
      doesOpenWithFence: firstLine === "---",
      text,
    }),
    isAtBundleRoot: folder === bundleDir,
    isOnBranch,
    kind: readKind(name),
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

/** Order findings by path, then line, with a file-wide one first. */
function compareFindings(left: CheckFinding, right: CheckFinding): number {
  if (left.path !== right.path) {
    return left.path < right.path ? -1 : 1;
  }

  return (left.line ?? 0) - (right.line ?? 0);
}

/** Count the findings at one severity. */
function countSeverity(params: {
  /** The findings to count. @example [] */
  findings: readonly CheckFinding[];

  /** The severity to count. @example "warning" */
  severity: CheckSeverity;
}): number {
  const { findings, severity } = params;

  return findings.filter((finding) => finding.severity === severity).length;
}

/**
 * Find where each `&` token that sets an anchor starts, in text order.
 *
 * - The tokens are the yaml package's CST, so a comment or a quoted string
 *   that names the anchor is never one of them.
 *
 * - They're sorted, since `CST.visit` reads an item's own tokens before the
 *   items of a key that is itself a collection, such as `? - &t a`.
 */
function findAnchorOffsets(params: {
  /**
   * The anchor's name, without its `&`.
   *
   * @example "t"
   */
  anchor: string;

  /**
   * The frontmatter's text, parsed again into tokens.
   *
   * @example "title: &t A"
   */
  text: string;
}): number[] {
  const { anchor, text } = params;
  const offsets: number[] = [];

  for (const token of new Parser().parse(text)) {
    if (token.type === "document") {
      CST.visit(token, (item) => {
        for (const property of [...item.start, ...(item.sep ?? [])]) {
          if (property.type === "anchor" && property.source === `&${anchor}`) {
            offsets.push(property.offset);
          }
        }
      });
    }
  }

  return offsets.sort((left, right) => left - right);
}

/**
 * Find what stops a frontmatter block loading as upstream's `validate.py`
 * loads it with PyYAML, or `undefined` when nothing does.
 *
 * - PyYAML reads the whole block before it builds a value, so a syntax
 *   error, an alias whose anchor isn't set before it, or an anchor set again
 *   is found there, whichever comes first in the text.
 *
 * - A key given twice, or a tag the core schema can't read, is found only
 *   while building, so it's the problem only when nothing else is wrong, in
 *   the order PyYAML builds the values (#382).
 */
function findParseProblem(params: {
  /** The parsed frontmatter block. @example parseFrontmatter(block.text) */
  doc: Document;

  /** The frontmatter block's text. @example `"type: Decision\n"` */
  text: string;
}): ParseProblem | undefined {
  const { doc, text } = params;
  const alias = findUnresolvedAlias(doc);
  const problems = [
    ...doc.errors
      .filter(({ code }) => code !== DUPLICATE_KEY)
      .map((error) => readErrorProblem(error)),
    alias !== undefined && isPlaced(alias)
      ? {
          index: alias.range[0],
          isDuplicateKey: false,
          reason: describeUnresolvedAlias(alias),
        }
      : undefined,
    ...readAnchorProblem({ doc, text }),
  ].filter((problem) => problem !== undefined);

  return (
    problems.sort((left, right) => left.index - right.index)[0] ??
    findBuildProblem({ doc, text })
  );
}

/**
 * Read the first anchor set a second time as a problem, as a list of none or
 * one, for `findParseProblem` to spread.
 *
 * - It's placed at the second `&` token that sets the anchor, since a node's
 *   range starts after its anchor, past any comment for a block collection.
 *
 * - The tokens always hold that second `&`, since the parser read the anchor
 *   from them; taking it from a list leaves no branch for its absence.
 */
function readAnchorProblem(params: {
  /**
   * The parsed frontmatter, walked for an anchor set a second time.
   *
   * @example `parseDocument(text)`
   */
  doc: Document;

  /**
   * The frontmatter's text, parsed into tokens for the `&` that sets it again.
   *
   * @example "title: &t A"
   */
  text: string;
}): ParseProblem[] {
  const { doc, text } = params;
  const repeated = findRepeatedAnchor(doc);

  if (repeated === undefined) {
    return [];
  }

  const { anchor } = repeated;

  return findAnchorOffsets({ anchor, text })
    .slice(1, 2)
    .map((index) => ({
      index,
      isDuplicateKey: false,
      reason: describeRepeatedAnchor(anchor),
    }));
}

/** Read one of the yaml package's errors as a problem, on one line. */
function readErrorProblem(error: YAMLError): ParseProblem {
  return {
    index: error.pos[0],
    isDuplicateKey: false,
    reason: error.message
      .replace(/\n[\s\S]*/u, "")
      .replace(/ at line \d+, column \d+:?$/u, ""),
  };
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
