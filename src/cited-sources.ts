/*
 * The paths in the repo a record's `sources` cite, by §6's rules, for the
 * source rules and for the draft rule, which names the ones a branch changed.
 *
 * - Only a `sources[].resource` that resolves to a path in the repo counts; a
 *   URL, and a scope descriptor, which has a space a path would
 *   percent-encode, are skipped.
 *
 * - A path may leave the bundle, since a record written from code cites the
 *   code.
 */

import path from "node:path";
import { isSeq } from "yaml";

import type { CheckedFile } from "./check-file.ts";

import { readTimestamp } from "./frontmatter/values.ts";
import { decodePath, hasScheme, splitSuffix } from "./markdown.ts";
import { type ParsedFile, readSourceIds } from "./spec-readers.ts";

/** How a phrase lists sources: `a`, `a and b`, or `a, b, and c`. */
const LIST_FORMAT = new Intl.ListFormat("en-US", { type: "conjunction" });

/** A `sources` entry whose `resource` resolves to a path in the repo. */
export type CitedSource = {
  /**
   * Its `id`, which a footnote's label joins (§5.1), or `undefined` when it
   * has none.
   *
   * @example "check"
   */
  id: string | undefined;

  /**
   * Its `resource` node, for the line a finding is on.
   *
   * @example `parsed.read(entry, "resource")`
   */
  node: unknown;

  /**
   * The path it resolves to, from the repo root, with `/` separators.
   *
   * @example "src/check.ts"
   */
  path: string;

  /**
   * Its `resource` as written.
   *
   * @example "../../src/check.ts"
   */
  resource: string;
};

/**
 * Name a record's sources as a phrase, such as "its sources a and b", for
 * `T001`'s message and for the sign-off comment that links each one.
 */
export function nameSources(names: readonly string[]): string {
  const noun = names.length === 1 ? "source" : "sources";

  return `its ${noun} ${LIST_FORMAT.format(names)}`;
}

/**
 * Read each `sources` entry whose `resource` resolves to a path in the repo,
 * a bare mapping as one entry (§11.2).
 */
export function readCitedSources(parsed: ParsedFile): CitedSource[] {
  const sources = parsed.get("sources");

  // Anything but a list is read as one entry, which yields nothing unless
  // it's a mapping.
  const entries: unknown[] = isSeq(sources) ? sources.items : [sources];

  return entries.flatMap((entry) => {
    const mapping = parsed.resolve(entry);
    const id = readTimestamp(parsed.read(mapping, "id"));
    const node = parsed.read(mapping, "resource");
    const resource = readTimestamp(node);

    if (resource === undefined) {
      return [];
    }

    const resolved = resolveSourcePath({ file: parsed.file, resource });

    return resolved === undefined
      ? []
      : [{ id, node, path: resolved, resource }];
  });
}

/**
 * Read each cited source by its `id`, leaving out an `id` two entries share,
 * since a footnote's label then joins neither for sure.
 */
export function readSourcesById(parsed: ParsedFile): Map<string, CitedSource> {
  const ids = readSourceIds(parsed).map(({ id }) => id);

  return new Map(
    readCitedSources(parsed).flatMap((source) =>
      source.id !== undefined &&
      ids.indexOf(source.id) === ids.lastIndexOf(source.id)
        ? [[source.id, source] as const]
        : []
    )
  );
}

/**
 * Write a path from the repo root as a record's `resource`, in place of one
 * it cites, or `undefined` when it can't be written as one that resolves to
 * the path.
 *
 * - From the bundle root, with a leading `/`, when the old one was and the
 *   path is in the bundle; else relative to the record's folder.
 *
 * - A `#` or `?` suffix the old one had is kept.
 *
 * - Only letters, digits, `_`, `-`, `.` and `/` are written, so no path
 *   needs a percent escape, or quotes in a plain YAML scalar.
 */
export function writeSourceResource(params: {
  /** The record that cites it. @example `readCheckedFile(…)` */
  file: CheckedFile;

  /** The path to cite, from the repo root. @example "src/b.ts" */
  path: string;

  /** The `resource` it replaces, as written. @example "../src/a.ts" */
  resource: string;
}): string | undefined {
  const { file, path: target, resource } = params;
  const fromBundle = path.posix.relative(file.bundleDir, target);
  const written =
    resource.startsWith("/") && !fromBundle.startsWith("../")
      ? `/${fromBundle}`
      : path.posix.relative(path.posix.dirname(file.filePath), target);
  const { suffix } = splitSuffix(resource);

  return /^[\w./-]+$/u.test(written) &&
    resolveSourcePath({ file, resource: written }) === target
    ? `${written}${suffix}`
    : undefined;
}

/**
 * Resolve a `resource` to a path from the repo root, by §6's rules, or
 * `undefined` when it isn't a path in the repo.
 *
 * - A value with a space is a scope descriptor, since a path would
 *   percent-encode it (§6).
 */
function resolveSourcePath(params: {
  /** The record that cites it. @example `readCheckedFile(…)` */
  file: CheckedFile;

  /** The `resource` as written. @example "../../src/check.ts" */
  resource: string;
}): string | undefined {
  const { file, resource } = params;

  if (
    /\s/u.test(resource) ||
    hasScheme(resource) ||
    resource.startsWith("//") ||
    resource.startsWith("#")
  ) {
    return undefined;
  }

  const clean = decodePath(splitSuffix(resource).value);
  const base = clean.startsWith("/")
    ? file.bundleDir
    : path.posix.dirname(file.filePath);
  const resolved = path.posix.join(base, clean).replace(/\/+$/u, "");

  return resolved === "." || resolved === ".." || resolved.startsWith("../")
    ? undefined
    : resolved;
}
