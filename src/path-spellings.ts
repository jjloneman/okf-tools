/*
 * The places a text names a cited file's path whole, and the same text with
 * each rewritten to the path the file has now.
 *
 * - `okf check --fix` rewrites them in a renamed source's `title` and in its
 *   footnote's definition, and `T006` reads a definition edited that way as
 *   link repair, so the two agree on what naming a path means.
 *
 * - Nothing here touches the file system or the clock.
 */

/** Where a cited file was renamed to, for one `resource`. */
export type SourceRename = {
  /** The old path, from the repo root. @example "src/a.ts" */
  path: string;

  /** The new path, from the repo root. @example "src/lib/a.ts" */
  renamedTo: string;

  /** The `resource` to write in place of the old. @example "../src/lib/a.ts" */
  resource: string;
};

/** An old path and the new one to write in its place. */
export type Spelling = readonly [from: string, to: string];

/**
 * An old path an edit may match: only characters that need no escape in any
 * YAML scalar, and at least one `/`, so a lone file name, such as `LICENSE`,
 * never matches a word of prose.
 */
const MATCHABLE_PATH = /^[\w.-]*\/[\w./-]*$/u;

/** A new path an edit may write: one no YAML scalar escapes. */
const WRITABLE_PATH = /^[\w./-]+$/u;

/** A `resource`'s `#fragment` or `?query`, which a text doesn't name. */
const RESOURCE_SUFFIX = /[#?].*$/su;

/**
 * Find each place a text names one of the old paths whole: with no path
 * character, letter or digit in any script, or `:` right before it, as in
 * `HEAD~1:src/a.ts`, and none, or `@`, right after it, as in
 * `src/a.ts@1.2.0`, but a `.` that ends a sentence.
 *
 * - The spellings never overlap, since a longer one ends in a shorter one
 *   only after a `/`, which no match may follow.
 */
export function findPaths(params: {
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
 * List the spellings of the old path a text may name, each with its new
 * one: the `resource` as written, without any `#fragment` or `?query`, and
 * the path from the repo root, each only when `MATCHABLE_PATH` allows the
 * old path and `WRITABLE_PATH` the new one, each once.
 */
export function listSpellings(params: {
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

/** Rewrite each old path a text names whole to its new one. */
export function rewritePaths(params: {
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
