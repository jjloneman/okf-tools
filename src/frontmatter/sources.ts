/*
 * Points a record's `sources` at the paths its cited files were renamed to,
 * in place, for `okf check --fix`.
 *
 * - Each `resource` is overwritten by the position the parser reports,
 *   keeping its quotes, and each place its entry's `title` names the old
 *   path whole is rewritten to the new one; nothing else is edited,
 *   `generated` and `verified` included, so a signed-off record stays
 *   signed off.
 *
 * - The result is checked to mean the original with only those values
 *   changed before it's returned.
 *
 * - Nothing here touches the file system or the clock.
 */

import { isDeepStrictEqual } from "node:util";
import { type Document, isMap, isScalar, isSeq } from "yaml";

import type { RecordVerification } from "./edit.ts";

import { parseRecord } from "./fields.ts";
import { findAmbiguity, TOO_MANY_ALIASES } from "./meaning.ts";
import { refuseLayout } from "./refuse.ts";
import { isPlaced, parseFrontmatter } from "./shared.ts";
import { applyEdits, type TextEdit, writeScalar } from "./text-edit.ts";
import { readString } from "./values.ts";

/** Where a cited file was renamed to, for one `resource`. */
export type SourceRename = {
  /** The old path, from the repo root. @example "src/a.ts" */
  path: string;

  /** The new path, from the repo root. @example "src/lib/a.ts" */
  renamedTo: string;

  /** The `resource` to write in place of the old. @example "../src/lib/a.ts" */
  resource: string;
};

/** An old path and the new one to write in its place in a `title`. */
type Spelling = readonly [from: string, to: string];

/** The edits that rewrite one entry's `title`, with the paths they rewrite. */
type TitleRewrite = {
  /** The edits, by position in the frontmatter. @example [] */
  edits: readonly TextEdit[];

  /**
   * The old paths, each with its new one.
   *
   * @example `[["src/a.ts", "src/b.ts"]]`
   */
  spellings: readonly Spelling[];
};

/** What a refusal tells the person to do instead. */
const HAND_EDIT_HINT = "cite the new path by hand";

/**
 * An old path a `title` edit may match: only characters that need no
 * escape in any YAML scalar, and at least one `/`, so a lone file name,
 * such as `LICENSE`, never matches a word of prose.
 */
const MATCHABLE_PATH = /^[\w.-]*\/[\w./-]*$/u;

/** A new path a `title` edit may write: one no YAML scalar escapes. */
const WRITABLE_PATH = /^[\w./-]+$/u;

/** A `resource`'s `#fragment` or `?query`, which a `title` doesn't name. */
const RESOURCE_SUFFIX = /[#?].*$/su;

/** The scalar styles a new `resource` can be written in, as written. */
const WRITABLE_STYLES: ReadonlySet<string | undefined> = new Set([
  "PLAIN",
  "QUOTE_DOUBLE",
  "QUOTE_SINGLE",
]);

/**
 * Point each `sources` entry whose `resource` is renamed at its new value,
 * a bare mapping as one entry (§11.2), and rewrite the old path where its
 * `title` names it whole.
 *
 * - The refusals `writeFields` makes guard it: no frontmatter, YAML that
 *   isn't valid or whose meaning is ambiguous, and a lone carriage return.
 *
 * - A `resource` to rename is refused when it, its entry or the `sources`
 *   list carries an anchor, which an alias elsewhere would follow, or it's
 *   a block scalar.
 *
 * - A `resource` that isn't written in an entry of its own, such as one
 *   an alias names, is refused too, so every rename asked for is made.
 *
 * - A `title` is never a reason to refuse: one that can't be rewritten by
 *   position to mean what's intended, such as an alias, one with an anchor,
 *   or one whose path is written with an escape, is left as it is.
 */
export function citeRenamedSources(params: {
  /**
   * Each `resource` to rename, as written, with where its file went.
   *
   * @example `new Map([["../src/a.ts", { path: "src/a.ts", renamedTo: "src/b.ts", resource: "../src/b.ts" }]])`
   */
  renames: ReadonlyMap<string, SourceRename>;

  /**
   * The record's text, frontmatter included.
   *
   * @example `"---\nsources: [{ resource: ../src/a.ts }]\n---\n"`
   */
  text: string;
}): RecordVerification {
  const { renames, text: recordText } = params;
  const parsed = parseRecord(recordText);

  if (!parsed.isOk) {
    return parsed;
  }

  const { block, doc } = parsed;
  const sources = doc.get("sources", true);
  const entries: unknown[] = isSeq(sources) ? sources.items : [sources];
  const edits: TextEdit[] = [];
  const titles = new Map<number, TitleRewrite>();
  const found = new Set<string>();

  for (const [index, entry] of entries.entries()) {
    if (!isMap(entry)) {
      continue;
    }

    const node = entry.get("resource", true);
    const value = readString(node);

    if (value === undefined) {
      continue;
    }

    const renamed = renames.get(value);

    if (renamed === undefined || !isScalar(node) || !isPlaced(node)) {
      continue;
    }

    if (
      node.anchor !== undefined ||
      entry.anchor !== undefined ||
      (isSeq(sources) && sources.anchor !== undefined) ||
      !WRITABLE_STYLES.has(node.type)
    ) {
      return refuseLayout({
        hint: HAND_EDIT_HINT,
        problem: `the \`resource\` ${value} carries an anchor or isn't on one line`,
      });
    }

    found.add(value);

    edits.push(
      writeScalar({ node, text: block.text, value: renamed.resource })
    );

    const spellings = listSpellings({ renamed, resource: value });
    const rewrites = planTitle({
      node: entry.get("title", true),
      spellings,
      text: block.text,
    });

    if (rewrites.length > 0) {
      titles.set(index, { edits: rewrites, spellings });
    }
  }

  const missing = [...renames.keys()].find((resource) => !found.has(resource));

  if (missing !== undefined) {
    return refuseLayout({
      hint: HAND_EDIT_HINT,
      problem: `the \`resource\` ${missing} isn't a value written in a \`sources\` entry`,
    });
  }

  const problem = checkRenamed({
    doc,
    edited: applyEdits({ edits, text: block.text }),
    renames,
    titled: new Map(),
  });

  if (problem !== undefined) {
    return refuseLayout({ hint: HAND_EDIT_HINT, problem });
  }

  // Each title is kept only while it reads as intended after its edits, so
  // one that can't be rewritten by position leaves the rest as they'd be.
  const kept = new Map<number, readonly Spelling[]>();
  let accepted = edits;

  for (const [index, title] of titles) {
    const tried = [...accepted, ...title.edits];
    const reason = checkRenamed({
      doc,
      edited: applyEdits({ edits: tried, text: block.text }),
      renames,
      titled: new Map([...kept, [index, title.spellings]]),
    });

    if (reason === undefined) {
      accepted = tried;
      kept.set(index, title.spellings);
    }
  }

  return {
    isOk: true,
    text: [
      recordText.slice(0, block.start),
      applyEdits({ edits: accepted, text: block.text }),
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Check that the edited frontmatter means the original with only the
 * renamed `resource` values, and the paths in the titles asked for,
 * changed.
 *
 * @returns why it doesn't, or `undefined` when it does.
 */
function checkRenamed(params: {
  /**
   * The frontmatter before the edits, as parsed.
   *
   * @example `parseFrontmatter(text)`
   */
  doc: Document;

  /** The frontmatter's text after them. @example `"sources: …\n"` */
  edited: string;

  /**
   * Each `resource` renamed, with where its file went.
   *
   * @example `new Map([["../src/a.ts", { path: "src/a.ts", renamedTo: "src/b.ts", resource: "../src/b.ts" }]])`
   */
  renames: ReadonlyMap<string, SourceRename>;

  /**
   * The entries whose `title` was rewritten, by position, with the paths
   * rewritten in it.
   *
   * @example `new Map([[0, [["src/a.ts", "src/b.ts"]]]])`
   */
  titled: ReadonlyMap<number, readonly Spelling[]>;
}): string | undefined {
  const { doc, edited, renames, titled } = params;
  const editedDoc = parseFrontmatter(edited);

  if (editedDoc.errors.length > 0 || findAmbiguity(editedDoc) !== undefined) {
    return "the new `resource` wouldn't be valid YAML";
  }

  try {
    // The frontmatter was parsed as a mapping, so it reads as an object.
    const expected = doc.toJS() as Record<string, unknown>;
    const { sources } = expected;
    const entries: unknown[] = Array.isArray(sources) ? sources : [sources];

    for (const [index, entry] of entries.entries()) {
      renameEntry({ entry, renames, spellings: titled.get(index) });
    }

    return isDeepStrictEqual(editedDoc.toJS(), expected)
      ? undefined
      : "the new `resource` would be read as something else";
  } catch {
    // The parser refuses to expand an alias used too many times.
    return TOO_MANY_ALIASES;
  }
}

/**
 * Find each place a text names one of the old paths whole: with no path
 * character, letter or digit in any script, or `:` right before it, as in
 * `HEAD~1:src/a.ts`, and none, or `@`, right after it, as in
 * `src/a.ts@1.2.0`, but a `.` that ends a sentence.
 *
 * - The spellings never overlap, since a longer one ends in a shorter one
 *   only after a `/`, which no match may follow.
 */
function findPaths(params: {
  /**
   * The old paths, each with its new one.
   *
   * @example `[["src/a.ts", "src/b.ts"]]`
   */
  spellings: readonly Spelling[];

  /** The text to search. @example "src/a.ts, which reads the config" */
  text: string;
}): {
  /** Where the old path ends in the text. @example 8 */
  end: number;

  /** Where the old path starts in the text. @example 0 */
  start: number;

  /** The new path to write there. @example "src/b.ts" */
  to: string;
}[] {
  const { spellings, text } = params;
  const before = String.raw`(?<![\p{L}\p{N}_./:-])`;
  const after = String.raw`(?![\p{L}\p{N}_/@-]|\.[\p{L}\p{N}_/-])`;

  return spellings.flatMap(([from, to]) =>
    [
      ...text.matchAll(
        new RegExp(
          String.raw`${before}${from.replaceAll(".", "\\.")}${after}`,
          "gu"
        )
      ),
    ].map(({ index }) => ({ end: index + from.length, start: index, to }))
  );
}

/**
 * List the spellings of the old path a `title` may name, each with its new
 * one: the `resource` as written, without any `#fragment` or `?query`, and
 * the path from the repo root, each only when `MATCHABLE_PATH` allows the
 * old path and `WRITABLE_PATH` the new one, each once.
 */
function listSpellings(params: {
  /**
   * Where the file went.
   *
   * @example
   * ```ts
   * {
   *   path: "src/a.ts",
   *   renamedTo: "src/b.ts",
   *   resource: "../src/b.ts",
   * }
   * ```
   */
  renamed: SourceRename;

  /** The old `resource` as written. @example "../src/a.ts" */
  resource: string;
}): Spelling[] {
  const { renamed, resource } = params;
  const pairs: Spelling[] = [
    [
      resource.replace(RESOURCE_SUFFIX, ""),
      renamed.resource.replace(RESOURCE_SUFFIX, ""),
    ],
    [renamed.path, renamed.renamedTo],
  ];

  return pairs.filter(
    ([from, to], index) =>
      MATCHABLE_PATH.test(from) &&
      WRITABLE_PATH.test(to) &&
      pairs.findIndex(([other]) => other === from) === index
  );
}

/**
 * Plan the edits that rewrite each old path a `title` names whole, by
 * position inside its own text, or none when it isn't a string scalar the
 * edits can reach, or carries an anchor an alias elsewhere would follow;
 * the failsafe schema reads every scalar as a string.
 */
function planTitle(params: {
  /** The entry's `title` node, if any. @example `entry.get("title", true)` */
  node: unknown;

  /**
   * The old paths, each with its new one.
   *
   * @example `[["src/a.ts", "src/b.ts"]]`
   */
  spellings: readonly Spelling[];

  /** The frontmatter's text. @example `"sources: …\n"` */
  text: string;
}): TextEdit[] {
  const { node, spellings, text } = params;

  if (!isScalar(node) || !isPlaced(node) || node.anchor !== undefined) {
    return [];
  }

  const [start, end] = node.range;

  return findPaths({ spellings, text: text.slice(start, end) }).map(
    (match) => ({
      end: start + match.end,
      start: start + match.start,
      text: match.to,
    })
  );
}

/**
 * Rename one parsed `sources` entry's `resource`, when it's renamed, and
 * the old paths in its `title` when asked.
 */
function renameEntry(params: {
  /** The entry, as parsed. @example `{ resource: "../src/a.ts" }` */
  entry: unknown;

  /**
   * Each `resource` renamed, with where its file went.
   *
   * @example `new Map([["../src/a.ts", { path: "src/a.ts", renamedTo: "src/b.ts", resource: "../src/b.ts" }]])`
   */
  renames: ReadonlyMap<string, SourceRename>;

  /**
   * The old paths to rewrite in its `title`, or `undefined` to leave it.
   *
   * @example `[["src/a.ts", "src/b.ts"]]`
   */
  spellings: readonly Spelling[] | undefined;
}): void {
  const { entry, renames, spellings } = params;

  if (typeof entry !== "object" || entry === null || !("resource" in entry)) {
    return;
  }

  const renamed =
    typeof entry.resource === "string"
      ? renames.get(entry.resource)
      : undefined;

  if (renamed !== undefined) {
    Object.assign(entry, { resource: renamed.resource });
  }

  // Only a title planned as a string scalar has spellings.
  if (spellings !== undefined) {
    const title: unknown = Reflect.get(entry, "title");

    Object.assign(entry, {
      title: rewritePaths({ spellings, text: String(title) }),
    });
  }
}

/** Rewrite each old path a text names whole to its new one. */
function rewritePaths(params: {
  /**
   * The old paths, each with its new one.
   *
   * @example `[["src/a.ts", "src/b.ts"]]`
   */
  spellings: readonly Spelling[];

  /** The text to rewrite. @example "src/a.ts, which reads the config" */
  text: string;
}): string {
  const { spellings, text } = params;

  return findPaths({ spellings, text })
    .sort((first, second) => second.start - first.start)
    .reduce(
      (rewritten, { end, start, to }) =>
        `${rewritten.slice(0, start)}${to}${rewritten.slice(end)}`,
      text
    );
}
