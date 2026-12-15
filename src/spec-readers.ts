/*
 * The readers `okf check`'s rules share: a file's parsed frontmatter, its
 * `verified` events, `sources` ids, footnotes and links, and its prose lines.
 *
 * - The spec, trust, source and house rules read with them, and so do
 *   `issue-links.ts` and `cited-sources.ts`, so every rule reads a record the
 *   same way.
 *
 * - `isDateOnly` is the spec rules' alone, kept beside `isValidTimestamp`,
 *   which shares §5's timestamp forms with it.
 */

import { isMap, isSeq } from "yaml";

import type { RuleHit } from "./check-engine.ts";
import type { CheckedFile } from "./check-file.ts";

import { resolveAlias } from "./frontmatter/shared.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import {
  isBlank,
  readFilledText,
  readTimestamp,
} from "./frontmatter/values.ts";
import { readBlockLines } from "./markdown-blocks.ts";
import { maskCode } from "./markdown-code.ts";
import { findBodyStart, splitLines } from "./markdown.ts";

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

/** A date alone, as a `log.md` heading and a date-only timestamp write it. */
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** A footnote reference or definition, and its label. */
const FOOTNOTE = /\[\^(?<label>[^\s\]]+)\]/gu;

/**
 * An inline link, not an image, and its target: in `<…>`, which may hold a
 * space, or bare, with parentheses balanced one deep, as `okf mv` reads it;
 * then an optional title in quotes or parentheses.
 */
const LINK = new RegExp(
  String.raw`(?<!!)\[[^\]]*\]\(\s*` +
    String.raw`(?:<(?<angled>[^<>\n]+)>` +
    String.raw`|(?<bare>[^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*))` +
    String.raw`(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)`,
  "gu"
);

/**
 * A whole link reference definition, up to its title: its label, and its
 * target, in `<…>` or bare, on the label's line or the next (§4.7).
 */
const REFERENCE = new RegExp(
  String.raw`^(?<head> {0,3}\[(?<label>(?:\\.|[^\n\\\]])+)\]:\s*)` +
    String.raw`(?<target><[^<>\n]*>|\S+)\s*$`,
  "u"
);

/**
 * Find each link reference definition in a body that starts a block, as
 * `readBlockLines` reads them (§4.7), the one reading `W115`, the house
 * rules, `okf mv` and `okf migrate` share.
 *
 * @example `findReferences({ body, masked })[0]?.target` // "a.md"
 */
export function findReferences(params: {
  /** The body as written. @example `"[a]: a.md\n"` */
  body: string;

  /**
   * The same body as `maskCode` blanks its code out.
   *
   * @example `"[a]: a.md\n"`
   */
  masked: string;
}): {
  /** Its label, as written. @example "a" */
  label: string;

  /** The 0-based line of the body it starts on. @example 0 */
  line: number;

  /** Where its target starts in the body. @example 5 */
  start: number;

  /** Its target as written, in any angle brackets. @example "a.md" */
  target: string;

  /** The 0-based line its target is on, `line` or the next. @example 0 */
  targetLine: number;
}[] {
  const { body, masked } = params;

  return readBlockLines(body).flatMap(({ definitionLength, start }, line) => {
    const match =
      definitionLength === undefined
        ? null
        : REFERENCE.exec(masked.slice(start, start + definitionLength));

    if (match === null) {
      return [];
    }

    const [, head = "", label = "", target = ""] = match;
    const targetStart = start + head.length;
    const around = [targetStart - 1, targetStart + target.length + 1] as const;

    // Masked code in the target or right beside it is part of it, so what's
    // left isn't the whole target.
    return body.slice(...around) === masked.slice(...around)
      ? [
          {
            label,
            line,
            start: targetStart,
            target,
            targetLine: head.includes("\n") ? line + 1 : line,
          },
        ]
      : [];
  });
}

/** Whether a parsed file is a concept: its `type` is non-empty text (§3.2). */
export function isConcept(parsed: ParsedFile): boolean {
  return readFilledText(parsed.get("type")) !== undefined;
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

/**
 * Whether a timestamp is in one of §5's forms and names a real instant: what
 * `readTime` reads, so `W101` and the trust reads never disagree.
 */
export function isValidTimestamp(value: string): boolean {
  return readTime(value).isValid;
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

/**
 * Read each item of a list field, a single item as a list of one and a blank
 * value as none (§11.2), each followed to its anchor.
 */
export function readListItems(params: {
  /** The parsed file. @example `readParsed(file)` */
  parsed: ParsedFile;

  /** The field's node. @example `parsed.get("parameters")` */
  value: unknown;
}): unknown[] {
  const { parsed, value } = params;

  if (isBlank(value)) {
    return [];
  }

  return (isSeq(value) ? value.items : [value]).map((item) =>
    parsed.resolve(item)
  );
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
 * Read a body's lines with its code blanked out, fenced, indented and
 * inline, each with its 1-based line in the file.
 */
export function readProseLines(file: CheckedFile): {
  /** The line's text, with code blanked out. @example "See [A](a.md)." */
  content: string;

  /** The 1-based line of the file it came from. @example 12 */
  line: number;
}[] {
  const bodyStart = findBodyStart(file.text);
  const body = file.text.slice(bodyStart);
  const firstLine = file.text.slice(0, bodyStart).split("\n").length;

  return splitLines(maskCode(body)).map(({ content }, index) => ({
    content,
    line: firstLine + index,
  }));
}

/**
 * Read each link reference definition in a file's body, its target outside
 * any `<…>`, as `[label]: target` (§6.1), with its lines in the file.
 *
 * @param text - The file's text, frontmatter and all.
 */
export function readReferences(text: string): {
  /** Its label, as written. @example "a" */
  label: string;

  /** The 1-based line of the file it starts on. @example 12 */
  line: number;

  /** Its target, outside any angle brackets. @example "a.md" */
  target: string;

  /** The 1-based line of the file its target is on. @example 12 */
  targetLine: number;
}[] {
  const bodyStart = findBodyStart(text);
  const body = text.slice(bodyStart);
  const firstLine = text.slice(0, bodyStart).split("\n").length;

  return findReferences({ body, masked: maskCode(body) }).map(
    ({ label, line, target, targetLine }) => ({
      label,
      line: firstLine + line,
      target: target.replace(/^<(?<inner>.*)>$/u, "$<inner>"),
      targetLine: firstLine + targetLine,
    })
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
 * Read each `sources` entry (§5.1), a bare mapping as one, as upstream's
 * `validate.py` reads them.
 */
export function readSources(parsed: ParsedFile): {
  /** The entry's place, for a message. @example "sources[0]" */
  field: string;

  /**
   * Whether the entry is a mapping with a `resource`, which §5.1 requires;
   * consumers ignore one without (§11.2).
   *
   * @example true
   */
  hasResource: boolean;

  /** The entry's `id`, as text, if it has one. @example "adr-1" */
  id: string | undefined;

  /** The entry's node. @example `new YAMLMap()` */
  node: unknown;

  /** Read one of the entry's keys. @example `read("author")` */
  read: (key: string) => unknown;
}[] {
  return readListItems({ parsed, value: parsed.get("sources") }).map(
    (node, index) => {
      const read = (key: string): unknown => parsed.read(node, key);

      return {
        field: `sources[${String(index)}]`,
        hasResource: isMap(node) && !isBlank(read("resource")),
        id: readTimestamp(read("id")),
        node,
        read,
      };
    }
  );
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
