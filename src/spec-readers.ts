/*
 * The readers `okf check`'s rule sets share: a file's parsed frontmatter, its
 * `verified` events, `sources` ids, footnotes and links, and its prose lines.
 *
 * - The spec rules read with them, and so do the trust, source and house
 *   rules, so every rule set reads a record the same way.
 */
import { DateTime } from "luxon";
import path from "node:path";
import { isMap, isScalar, isSeq } from "yaml";

import type {
  BundleHit,
  CheckedBundle,
  CheckedFile,
  RuleHit,
} from "./check-engine.ts";

import {
  isNullScalar,
  readTimestamp,
  resolveAlias,
} from "./frontmatter/shared.ts";
import { findBodyStart, maskCode, splitLines } from "./markdown.ts";

/** A parsed file's frontmatter, as the concept and index rules read it. */
export type ParsedFile = {
  /**
   * The file.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /**
   * Read a top-level key's value, an alias resolved.
   *
   * @example `parsed.get("status")`
   */
  get: (key: string) => unknown;

  /**
   * The top-level keys' nodes, in the order they're written.
   *
   * @example `[typeKey, titleKey]`
   */
  keys: readonly unknown[];

  /**
   * Read a key of a mapping, an alias resolved for either, or `undefined`
   * when the value isn't a mapping.
   *
   * @example `read(parsed.get("generated"), "by")`
   */
  read: (from: unknown, key: string) => unknown;

  /**
   * Follow an alias to the node its anchor names, or return the node.
   *
   * @example `resolve(item)`
   */
  resolve: (node: unknown) => unknown;
};

/** A date-time with an offset, in RFC 3339's form. */
const DATE_TIME =
  /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/u;

/** A date alone, as a `log.md` heading and a date-only timestamp write it. */
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** A footnote reference or definition, and its label. */
const FOOTNOTE = /\[\^(?<label>[^\s\]]+)\]/gu;

/** An inline link, not an image, and its target. */
const LINK =
  /(?<!!)\[[^\]]*\]\(\s*<?(?<target>[^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/gu;

/**
 * Whether a bundle reads a bare path field from its root too, v0.2's
 * reading (§6.2): its root `index.md` declares `okf_version` 0.2 or earlier,
 * or no version it can be read as.
 */
export function canFallBackToRoot(bundle: CheckedBundle): boolean {
  const indexPath = path.posix.join(bundle.bundleDir, "index.md");
  const index = bundle.files.find((file) => file.filePath === indexPath);
  const parsed = index === undefined ? undefined : readParsed(index);
  const declared = readTimestamp(parsed?.get("okf_version"))?.split(".");

  if (!declared?.every((part) => /^\d+$/u.test(part))) {
    return true;
  }

  // Compared as upstream compares tuples, so 0.2.1 is past 0.2.
  const [major = 0, minor = 0, ...rest] = declared.map(Number);

  return major === 0 && (minor < 2 || (minor === 2 && rest.length === 0));
}

/**
 * Decode a link's or path field's percent escapes, or keep it as written
 * when they're bad.
 */
export function decodePath(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/**
 * Whether a value counts as absent (§11.2): missing, null, an empty string,
 * or an empty list.
 */
export function isBlank(node: unknown): boolean {
  return (
    node === undefined ||
    (isScalar(node) && (isNullScalar(node) || node.value === "")) ||
    (isSeq(node) && node.items.length === 0)
  );
}

/** Whether a parsed file is a concept: its `type` is non-empty text (§3.2). */
export function isConcept(parsed: ParsedFile): boolean {
  return (readTimestamp(parsed.get("type")) ?? "").trim() !== "";
}

/** Whether a file is a concept: Markdown whose `type` is non-empty (§3.2). */
export function isConceptFile(file: CheckedFile): boolean {
  const parsed = readParsed(file);

  return file.kind === "markdown" && parsed !== undefined && isConcept(parsed);
}

/** Whether a timestamp is a real date alone, with no time. */
export function isDateOnly(value: string): boolean {
  return DATE.test(value) && isValidTimestamp(value);
}

/** Whether a timestamp is in one of §5's forms and names a real instant. */
export function isValidTimestamp(value: string): boolean {
  return (
    (DATE_TIME.test(value) || DATE.test(value)) &&
    DateTime.fromISO(value, { zone: "utc" }).isValid
  );
}

/** Blank out each inline link on a line, keeping every offset. */
export function maskLinks(content: string): string {
  return content.replaceAll(LINK, (link) => " ".repeat(link.length));
}

/** Read each `verified` event, a bare mapping as one (§5.2). */
export function readEvents(parsed: ParsedFile): {
  /** The event's `at` node. @example `new Scalar("2026-11-25T21:24:51Z")` */
  at: unknown;

  /** The event's `by` node. @example `new Scalar("human:jjloneman")` */
  by: unknown;

  /** The event's position in `verified`. @example 0 */
  index: number;

  /** Whether the event has both a `by` and an `at`. @example true */
  isComplete: boolean;

  /** The event's mapping node. @example `new YAMLMap()` */
  node: unknown;
}[] {
  const verified = parsed.get("verified");

  if (isBlank(verified)) {
    return [];
  }

  const items: unknown[] = isSeq(verified) ? verified.items : [verified];

  return items.map((item, index) => {
    const node = parsed.resolve(item);
    const by = parsed.read(node, "by");
    const at = parsed.read(node, "at");

    return {
      at,
      by,
      index,
      isComplete: !isBlank(by) && !isBlank(at),
      node,
    };
  });
}

/**
 * Read each footnote label in a body's prose, wherever it's used, and
 * whether that use is the footnote's definition, `[^label]:` opening a line.
 */
export function readFootnotes(file: CheckedFile): {
  /**
   * Whether this use opens a line as the footnote's definition.
   *
   * @example true
   */
  isDefinition: boolean;

  /** The footnote's label, without the `[^` and `]`. @example "1" */
  label: string;

  /** The 1-based line of the use in the file. @example 12 */
  line: number;
}[] {
  return readProseLines(file).flatMap(({ content, line }) =>
    [...content.matchAll(FOOTNOTE)].map((match) => ({
      isDefinition:
        /^ {0,3}$/u.test(content.slice(0, match.index)) &&
        content.charAt(match.index + match[0].length) === ":",
      label: match.slice(1).join(""),
      line,
    }))
  );
}

/** Read the target of each inline link on a line, not an image's. */
export function readLinkTargets(content: string): string[] {
  return [...content.matchAll(LINK)].map((match) => match.slice(1).join(""));
}

/** Read a file's parsed frontmatter, or `undefined` when it has none. */
export function readParsed(file: CheckedFile): ParsedFile | undefined {
  if (file.frontmatter.kind !== "parsed") {
    return undefined;
  }

  const { doc, map } = file.frontmatter;
  const read = (from: unknown, key: string): unknown => {
    const resolved = resolveAlias({ doc, node: from });

    return isMap(resolved)
      ? resolveAlias({ doc, node: resolved.get(key, true) })
      : undefined;
  };

  return {
    file,
    get: (key) => read(map, key),
    keys: (map?.items ?? []).map(({ key }) => key),
    read,
    resolve: (node) => resolveAlias({ doc, node }),
  };
}

/**
 * Read a body's lines with fenced code and inline code blanked out, each with
 * its 1-based line in the file.
 */
export function readProseLines(file: CheckedFile): {
  /** The line's text, with code blanked out. @example "See [A](a.md)." */
  content: string;

  /** The 1-based line of the file it came from. @example 12 */
  line: number;
}[] {
  const bodyStart = findBodyStart(file.text);
  const lineOffset = file.text.slice(0, bodyStart).split("\n").length - 1;

  return splitLines(maskCode(file.text.slice(bodyStart))).map(
    ({ content }, index) => ({ content, line: lineOffset + index + 1 })
  );
}

/**
 * Read the `id` of each `sources` entry that has one as text, a bare mapping
 * as one entry (§11.2).
 */
export function readSourceIds(parsed: ParsedFile): {
  /** The entry's `id`, as text. @example "adr-1" */
  id: string;

  /** The entry's `id` node. @example `new Scalar("adr-1")` */
  node: unknown;
}[] {
  const sources = parsed.get("sources");
  const entries: unknown[] = isSeq(sources) ? sources.items : [sources];

  return entries.flatMap((entry) => {
    const node = parsed.read(parsed.resolve(entry), "id");
    const id = readTimestamp(node);

    return id === undefined ? [] : [{ id, node }];
  });
}

/**
 * Run a check over a concept's frontmatter, or find nothing in any other file.
 */
export function withConcept(
  file: CheckedFile,
  check: (parsed: ParsedFile) => RuleHit[]
): RuleHit[] {
  const parsed = readParsed(file);

  return file.kind === "markdown" && parsed !== undefined && isConcept(parsed)
    ? check(parsed)
    : [];
}

/**
 * Run a check over each file of a bundle, told whether the bundle reads a
 * bare path from its root too, and name each finding's file.
 */
export function withEachFile(params: {
  /**
   * The bundle whose files to check.
   *
   * @example `{ bundleDir: "docs/decisions", files: […] }`
   */
  bundle: CheckedBundle;

  /** The check to run on each file. @example `(file, canFallBack) => []` */
  check: (file: CheckedFile, canFallBack: boolean) => RuleHit[];
}): BundleHit[] {
  const { bundle, check } = params;
  const canFallBack = canFallBackToRoot(bundle);

  return bundle.files.flatMap((file) =>
    check(file, canFallBack).map((hit) => ({ ...hit, path: file.filePath }))
  );
}
