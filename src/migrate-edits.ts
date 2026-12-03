/*
 * The edits `okf migrate` plans for one file, applied by position, and the
 * checks that the frontmatter they leave means only what was intended.
 */
import { isDeepStrictEqual } from "node:util";
import { Document, isAlias, visit } from "yaml";

import type { Frontmatter } from "./frontmatter/shared.ts";
import type { MigrateNote } from "./migrate-plan.ts";

import {
  describeYamlErrors,
  parseFrontmatter,
  splitFrontmatter,
} from "./frontmatter/shared.ts";

/** One replacement in a file's text, by position. */
export type Edit = {
  /**
   * Where the replaced text ends.
   *
   * @example 24
   */
  end: number;

  /**
   * Where it starts.
   *
   * @example 14
   */
  start: number;

  /**
   * What replaces it.
   *
   * @example `"\"0.3\""`
   */
  text: string;
};

/** What one file's plan came to: its edits and its notes. */
export type FilePlan = {
  /**
   * The edits, in any order.
   *
   * @example `[{ end: 24, start: 14, text: "../b.md" }]`
   */
  edits: Edit[];

  /**
   * What it reports.
   *
   * @example `[{ filePath: "docs/a/b.md", level: "check", message: "…" }]`
   */
  notes: MigrateNote[];
};

/** A value an edit is meant to set, at its keys from the frontmatter's top. */
export type IntendedChange = {
  /**
   * The keys and list positions from the top of the frontmatter.
   *
   * @example `["sources", 0, "resource"]`
   */
  keys: readonly (number | string)[];

  /** The value to set. @example "../metrics/margin.md" */
  value: string;
};

/**
 * Why frontmatter with an anchor or alias isn't edited: replacing an anchored
 * value would change every alias to it too.
 */
export const ANCHORS_REFUSAL =
  "uses YAML anchors or aliases, which okf migrate doesn't edit, since a change would reach every alias; edit it by hand";

/** Apply edits to a text, from the last to the first, so positions hold. */
export function applyEdits(params: {
  /**
   * The edits to apply, in any order, none overlapping another.
   *
   * @example `[{ end: 24, start: 14, text: "../b.md" }]`
   */
  edits: readonly Edit[];

  /**
   * The text the edits' positions refer to.
   *
   * @example `"---\nsources: []\n---\n"`
   */
  text: string;
}): string {
  const { edits } = params;
  let { text } = params;

  for (const edit of [...edits].sort(
    (left, right) => right.start - left.start
  )) {
    text = `${text.slice(0, edit.start)}${edit.text}${text.slice(edit.end)}`;
  }

  return text;
}

/**
 * Check that edited frontmatter means the original plus the intended values,
 * and nothing more.
 *
 * @returns why it doesn't, or `undefined` when it does.
 */
export function checkFrontmatter(params: {
  /** The text after the edits. @example `"---\nokf_version: \"0.3\"\n---\n"` */
  after: string;

  /** The text before the edits. @example `"---\ntitle: Decisions\n---\n"` */
  before: string;

  /**
   * The values the edits are meant to set, and nothing else.
   *
   * @example `[{ keys: ["okf_version"], value: "0.3" }]`
   */
  intended: readonly IntendedChange[];
}): string | undefined {
  const { after, before, intended } = params;
  const edited = readFrontmatterDoc(after);
  const expected = new Document(readFrontmatterDoc(before).toJS() ?? {});

  for (const { keys, value } of intended) {
    expected.setIn(keys, value);
  }

  // A last guard: no edit planned today parses to anything else, but one
  // that did must never be written.
  return describeYamlErrors(edited) === undefined &&
    isDeepStrictEqual(edited.toJS(), expected.toJS())
    ? undefined
    : "the edit wouldn't leave the frontmatter as valid YAML meaning only what's intended";
}

/** Whether a frontmatter holds a YAML anchor or alias anywhere. */
export function hasAnchors(doc: Document): boolean {
  let isFound = false;

  visit(doc, {
    Node: (_key, node) => {
      if (isAlias(node) || node.anchor !== undefined) {
        isFound = true;

        return visit.BREAK;
      }

      return undefined;
    },
  });

  return isFound;
}

/** Parse a text's frontmatter, or an empty document when it has none. */
function readFrontmatterDoc(text: string): Frontmatter {
  return parseFrontmatter(splitFrontmatter(text)?.text ?? "");
}
