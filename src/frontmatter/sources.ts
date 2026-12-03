import type { Document } from "yaml";

/*
 * Points a record's `sources` at the paths its cited files were renamed to,
 * in place, for `okf check --fix`.
 *
 * - Each `resource` is overwritten by the position the parser reports,
 *   keeping its quotes, and nothing else is edited, `generated` and
 *   `verified` included, so a signed-off record stays signed off.
 *
 * - The result is checked to mean the original with only those `resource`
 *   values changed before it's returned.
 *
 * - Nothing here touches the file system or the clock.
 */
import { isDeepStrictEqual } from "node:util";
import { isMap, isScalar, isSeq } from "yaml";

import type { RecordVerification, TextEdit } from "./edit.ts";

import { applyEdits, writeScalar } from "./edit.ts";
import { parseRecord } from "./fields.ts";
import { findAmbiguity, TOO_MANY_ALIASES } from "./meaning.ts";
import { isPlaced, parseFrontmatter, readString } from "./shared.ts";
import { REFUSAL_KINDS } from "./types.ts";

/** What a refusal tells the person to do instead. */
const HAND_EDIT_HINT = "cite the new path by hand";

/** The scalar styles a new `resource` can be written in, as written. */
const WRITABLE_STYLES: ReadonlySet<string | undefined> = new Set([
  "PLAIN",
  "QUOTE_DOUBLE",
  "QUOTE_SINGLE",
]);

/**
 * Point each `sources` entry whose `resource` is renamed at its new value,
 * a bare mapping as one entry (§11.2).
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
 */
export function citeRenamedSources(params: {
  /**
   * Each `resource` to rename, as written, with what to write in its place.
   *
   * @example `new Map([["../src/a.ts", "../src/b.ts"]])`
   */
  renames: ReadonlyMap<string, string>;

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
  const found = new Set<string>();

  for (const entry of entries) {
    const node = isMap(entry) ? entry.get("resource", true) : undefined;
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
      (isMap(entry) && entry.anchor !== undefined) ||
      (isSeq(sources) && sources.anchor !== undefined) ||
      !WRITABLE_STYLES.has(node.type)
    ) {
      return refuseLayout(
        `the \`resource\` ${value} carries an anchor or isn't on one line`
      );
    }

    found.add(value);
    edits.push(writeScalar({ node, text: block.text, value: renamed }));
  }

  const missing = [...renames.keys()].find((resource) => !found.has(resource));

  if (missing !== undefined) {
    return refuseLayout(
      `the \`resource\` ${missing} isn't a value written in a \`sources\` entry`
    );
  }

  const edited = applyEdits({ edits, text: block.text });
  const problem = checkRenamed({ doc, edited, renames });

  if (problem !== undefined) {
    return refuseLayout(problem);
  }

  return {
    isOk: true,
    text: [
      recordText.slice(0, block.start),
      edited,
      recordText.slice(block.end),
    ].join(""),
  };
}

/**
 * Check that the edited frontmatter means the original with only the
 * renamed `resource` values changed.
 *
 * @returns why it doesn't, or `undefined` when it does.
 */
function checkRenamed(params: {
  /** The frontmatter before the edits, as parsed. @example `parseFrontmatter(text)` */
  doc: Document;

  /** The frontmatter's text after them. @example `"sources: …\n"` */
  edited: string;

  /**
   * Each `resource` renamed, with its new value.
   *
   * @example `new Map([["../src/a.ts", "../src/b.ts"]])`
   */
  renames: ReadonlyMap<string, string>;
}): string | undefined {
  const { doc, edited, renames } = params;
  const editedDoc = parseFrontmatter(edited);

  if (editedDoc.errors.length > 0 || findAmbiguity(editedDoc) !== undefined) {
    return "the new `resource` wouldn't be valid YAML";
  }

  try {
    // The frontmatter was parsed as a mapping, so it reads as an object.
    const expected = doc.toJS() as Record<string, unknown>;
    const { sources } = expected;

    for (const entry of Array.isArray(sources) ? sources : [sources]) {
      renameEntry({ entry, renames });
    }

    return isDeepStrictEqual(editedDoc.toJS(), expected)
      ? undefined
      : "the new `resource` would be read as something else";
  } catch {
    // The parser refuses to expand an alias used too many times.
    return TOO_MANY_ALIASES;
  }
}

/** Refuse a record whose layout can't be edited here. */
function refuseLayout(problem: string): RecordVerification {
  return {
    isOk: false,
    kind: REFUSAL_KINDS.unsupportedLayout,
    reason: `${problem}; ${HAND_EDIT_HINT}`,
  };
}

/** Rename one parsed `sources` entry's `resource`, when it's renamed. */
function renameEntry(params: {
  /** The entry, as parsed. @example `{ resource: "../src/a.ts" }` */
  entry: unknown;

  /**
   * Each `resource` renamed, with its new value.
   *
   * @example `new Map([["../src/a.ts", "../src/b.ts"]])`
   */
  renames: ReadonlyMap<string, string>;
}): void {
  const { entry, renames } = params;

  if (typeof entry !== "object" || entry === null || !("resource" in entry)) {
    return;
  }

  const renamed =
    typeof entry.resource === "string"
      ? renames.get(entry.resource)
      : undefined;

  if (renamed !== undefined) {
    Object.assign(entry, { resource: renamed });
  }
}
