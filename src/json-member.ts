/*
 * Write one member of a JSON file by position, such as a setting of
 * `okf.config.json`, the `hooks` member of Claude Code's
 * `.claude/settings.json`, or one setting inside `package.json`'s `okf`
 * member, so the rest of the file keeps its text byte for byte.
 *
 * - Only the member's value is replaced, or one member is added after the
 *   last; every other key, escape, number, comment and line keeps its form.
 *
 * - A member is a top-level one, or one inside a top-level member's object
 *   when its members sit on lines of their own.
 *
 * - It reads the text with the tokenizer `parseJsonc` uses, so a comment,
 *   or a quote or brace inside one, never moves a member's bounds.
 *
 * - The new value follows the file's own layout: its indent, its line
 *   breaks, and whether its arrays sit on one line.
 */

import { isPlainObject } from "./json.ts";
import { isTrivia, type JsoncToken, tokenizeJsonc } from "./jsonc.ts";

/** A member's key, as the text holds it. */
type KeyToken = {
  /** The offset of the key's opening quote. @example 4 */
  start: number;

  /** The key, unescaped. @example "okf" */
  text: string;
};

/** Where a top-level member sits in the text. */
type MemberSpan = {
  /** The offset just past the value's last character. @example 42 */
  end: number;

  /** The member's key, unescaped. @example "okf" */
  key: string;

  /** The offset of the key's opening quote. @example 4 */
  keyStart: number;

  /** The offset of the value's first character. @example 30 */
  start: number;
};

/** The top-level object's braces and members, by position. */
type ObjectLayout = {
  /** The offset of the closing `}`. @example 80 */
  close: number;

  /** Each member, in order. @example [] */
  members: MemberSpan[];

  /** The offset of the opening `{`. @example 0 */
  open: number;
};

/** The layout a new value is written in. */
type ValueLayout = {
  /** One level of the file's indent. @example "  " */
  indent: string;

  /**
   * Whether the file keeps its arrays of strings on one line, as Prettier does.
   *
   * @example true
   */
  isInline: boolean;

  /** The line break the file uses. @example `"\n"` */
  lineBreak: string;
};

/**
 * Write a value as a top-level member of a JSON file's text.
 *
 * - The text must hold an object, as JSON or as JSON with comments, as its
 *   reader has already checked; the last member with the key is the one
 *   replaced, as `JSON.parse` reads the last.
 */
export function writeJsonMember(params: {
  /** The member's key. @example "okf" */
  key: string;

  /**
   * The file's text.
   *
   * @example `"{\n  \"name\": \"x\"\n}\n"`
   */
  text: string;

  /**
   * The member's new value, any JSON value.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  value: unknown;
}): string {
  const { key, text, value } = params;

  return writeObjectMember({
    isInline: hasInlineArrays(text),
    key,
    text,
    unit: undefined,
    value,
  });
}

/**
 * Write a value as a member of the object a top-level member holds, such as
 * one setting inside `package.json`'s `okf`, keeping every other byte.
 *
 * - The last `parent` member is the one written into, and in it the last
 *   member with the key, as `JSON.parse` reads the last.
 *
 * - Each level inside the new value adds one indent unit: the members' indent
 *   less the leading white space of the object's closing brace's line.
 *
 * @returns the new text, or `undefined` when it can't be written in place:
 *   no `parent` member, a value that isn't an object, an object with no
 *   members, a first member that doesn't start a line of its own, or one
 *   that isn't indented past the closing brace's line.
 */
export function writeNestedJsonMember(params: {
  /** The member's key, inside the parent's object. @example "displayNames" */
  key: string;

  /** The top-level member that holds the object. @example "okf" */
  parent: string;

  /**
   * The file's text.
   *
   * @example `"{\n  \"okf\": {\n    \"bundles\": [\"docs\"]\n  }\n}\n"`
   */
  text: string;

  /**
   * The member's new value, any JSON value.
   *
   * @example `{ "human:ana": "Ana" }`
   */
  value: unknown;
}): string | undefined {
  const { key, parent, text, value } = params;
  const holder = readObjectLayout(text)
    .members.filter((member) => member.key === parent)
    .at(-1);

  if (holder === undefined || text.charAt(holder.start) !== "{") {
    return undefined;
  }

  const object = text.slice(holder.start, holder.end);
  const layout = readObjectLayout(object);
  const { lead } = readLead({ layout, text: object });

  if (layout.members.length === 0 || lead === undefined) {
    return undefined;
  }

  // The closing brace sits at the object's own indent, as Prettier writes it.
  const closeLine = object.slice(
    object.lastIndexOf("\n", layout.close) + 1,
    layout.close
  );
  const base = closeLine.slice(
    0,
    closeLine.length - closeLine.trimStart().length
  );

  if (!lead.startsWith(base) || lead.length === base.length) {
    return undefined;
  }

  const written = writeObjectMember({
    isInline: hasInlineArrays(text),
    key,
    text: object,
    unit: lead.slice(base.length),
    value,
  });

  return `${text.slice(0, holder.start)}${written}${text.slice(holder.end)}`;
}

/**
 * Add a member on a line of its own after the last one, past the comments on
 * that member's line, so each comment stays beside the member it was on.
 *
 * - A trailing comma after the last member stays after the new one.
 */
function appendOnNewLine(params: {
  /** The offset just past the last member's value. @example 20 */
  end: number;

  /** The new member, with its line break and indent. @example `'\n  "a": 1'` */
  member: string;

  /** The file's text. @example `'{\n  "b": 2 // two\n}\n'` */
  text: string;
}): string {
  const { end, member, text } = params;
  const after = tokenizeJsonc(text.slice(end));
  const comma = after.find((token) => !isTrivia(token));
  const hasTrailing =
    comma !== undefined && text.charAt(end + comma.start) === ",";
  const from = hasTrailing ? comma.end : 0;

  // The line's end, past its comments, or `from` when the object closes first.
  let lineEnd = from;

  for (const token of after.filter((each) => each.start >= from)) {
    const slice = text.slice(end + token.start, end + token.end);
    const lineBreak = slice.search(/[\n\r]/u);

    if (token.kind === "space" && lineBreak !== -1) {
      lineEnd = token.start + lineBreak;
      break;
    }

    if (!isTrivia(token) || lineBreak !== -1) {
      break;
    }
  }

  const head = text.slice(0, end);
  const between = text.slice(end, end + lineEnd);
  const tail = text.slice(end + lineEnd);

  return hasTrailing
    ? `${head}${between}${member},${tail}`
    : `${head},${between}${member}${tail}`;
}

/** Format a value as it sits on a line at the `outer` indent. */
function formatItem(
  params: {
    /** The indent of the line the value starts on. @example "    " */
    outer: string;

    /** The value. @example ["docs"] */
    value: unknown;
  } & ValueLayout
): string {
  const { indent, isInline, lineBreak, outer, value } = params;

  return isInline && isStringArray(value)
    ? `[${value.map((element) => JSON.stringify(element)).join(", ")}]`
    : JSON.stringify(value, undefined, indent).replaceAll(
        "\n",
        `${lineBreak}${outer}`
      );
}

/**
 * Format a member's value as it sits on the member's line: an object one key
 * per line, and anything else as `formatItem` does.
 *
 * - An array of strings sits on one line when the file keeps its arrays on
 *   one line, as Prettier does, and one item per line otherwise.
 */
function formatValue(
  params: {
    /** The indent of the member's line. @example "    " */
    lead: string;

    /** The value. @example `{ bundles: ["docs/decisions"] }` */
    value: unknown;
  } & ValueLayout
): string {
  const { indent, lead, lineBreak, value } = params;

  if (!isPlainObject(value)) {
    return formatItem({ ...params, outer: lead });
  }

  // An empty object has no lines to break, as `JSON.stringify` writes it.
  if (Object.keys(value).length === 0) {
    return "{}";
  }

  const inner = `${lead}${indent}`;
  const lines = Object.entries(value).map(
    ([key, item]) =>
      `${inner}${JSON.stringify(key)}: ${formatItem({ ...params, outer: inner, value: item })}`
  );

  return `{${lineBreak}${lines.join(`,${lineBreak}`)}${lineBreak}${lead}}`;
}

/** Whether a file keeps its arrays of strings on one line, as Prettier does. */
function hasInlineArrays(text: string): boolean {
  return /\[[^\n\]]*"[^\n\]]*\]/u.test(text);
}

/** Whether a value is an array of strings, which Prettier keeps on one line. */
function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

/** List the comments between the top-level object's braces, by offset. */
function listComments(params: {
  /** The object's braces and members. @example `{ close: 1, … }` */
  layout: ObjectLayout;

  /** The file's text. @example `"{\n  // why\n}\n"` */
  text: string;
}): JsoncToken[] {
  const { layout, text } = params;
  const offset = layout.open + 1;

  return tokenizeJsonc(text.slice(offset, layout.close))
    .filter((token) => token.kind === "comment")
    .map((token) => ({
      ...token,
      end: token.end + offset,
      start: token.start + offset,
    }));
}

/**
 * Read the indent of an object's members from its first member, or with
 * none, its first comment, when that line starts with white space alone.
 */
function readLead(params: {
  /** The object's braces and members. @example `{ close: 1, … }` */
  layout: ObjectLayout;

  /** The object's text. @example `"{\n  \"a\": 1\n}"` */
  text: string;
}): {
  /** The comments, listed only when there are no members. @example [] */
  comments: JsoncToken[];

  /** The members' indent, or `undefined` when compact. @example "  " */
  lead: string | undefined;
} {
  const { layout, text } = params;
  const first = layout.members[0];
  const comments = first === undefined ? listComments({ layout, text }) : [];
  const anchor = first?.keyStart ?? comments[0]?.start;

  if (anchor === undefined) {
    return { comments, lead: undefined };
  }

  const line = text.slice(text.lastIndexOf("\n", anchor) + 1, anchor);

  return { comments, lead: /^[ \t]+$/u.test(line) ? line : undefined };
}

/**
 * Find the top-level object's braces, and each member's key and value span,
 * in text that holds an object, past any comments.
 */
function readObjectLayout(text: string): ObjectLayout {
  const members: MemberSpan[] = [];
  let close = text.length;
  let depth = 0;
  let isKeyNext = false;
  let isValueNext = false;
  let key: KeyToken | undefined;
  let lastEnd = 0;
  let open = 0;
  let start = 0;

  /** Record the member whose value ended at `lastEnd`. */
  const finishMember = (): void => {
    if (key !== undefined) {
      members.push({ end: lastEnd, key: key.text, keyStart: key.start, start });
      key = undefined;
    }
  };

  for (const token of tokenizeJsonc(text).filter((each) => !isTrivia(each))) {
    const char = text.charAt(token.start);

    if (depth === 1 && isValueNext) {
      start = token.start;
      isValueNext = false;
    }

    if (token.kind === "punctuation" && (char === "{" || char === "[")) {
      open = depth === 0 ? token.start : open;
      isKeyNext ||= depth === 0;
      depth += 1;
    } else if (token.kind === "punctuation" && (char === "}" || char === "]")) {
      depth -= 1;

      if (depth === 0) {
        finishMember();
        close = token.start;
        break;
      }
    } else if (depth === 1 && char === ",") {
      finishMember();
      isKeyNext = true;
    } else if (depth === 1 && char === ":") {
      isValueNext = true;
    } else if (depth === 1 && isKeyNext) {
      key = {
        start: token.start,
        text: JSON.parse(text.slice(token.start, token.end)) as string,
      };

      isKeyNext = false;
    }

    lastEnd = token.end;
  }

  return { close, members, open };
}

/**
 * Write a value as a member of the object a text opens with, as
 * `writeJsonMember` describes.
 */
function writeObjectMember(params: {
  /**
   * Whether the file keeps its arrays of strings on one line.
   *
   * @example true
   */
  isInline: boolean;

  /** The member's key. @example "okf" */
  key: string;

  /** The object's text. @example `"{\n  \"name\": \"x\"\n}"` */
  text: string;

  /**
   * One level of the file's indent, or `undefined` when it's the members'
   * own indent, as at the top level.
   *
   * @example "  "
   */
  unit: string | undefined;

  /** The member's new value, any JSON value. @example ["docs"] */
  value: unknown;
}): string {
  const { isInline, key, text, unit, value } = params;
  const layout = readObjectLayout(text);
  const { comments, lead } = readLead({ layout, text });
  const lineBreak = text.includes("\r\n") ? "\r\n" : "\n";

  const json =
    lead === undefined
      ? JSON.stringify(value)
      : formatValue({
          indent: unit ?? lead,
          isInline,
          lead,
          lineBreak,
          value,
        });

  const existing = layout.members.filter((member) => member.key === key).at(-1);

  if (existing !== undefined) {
    return `${text.slice(0, existing.start)}${json}${text.slice(existing.end)}`;
  }

  const name = JSON.stringify(key);
  const member =
    lead === undefined
      ? `${name}:${json}`
      : `${lineBreak}${lead}${name}: ${json}`;

  const last = layout.members.at(-1);

  /*
   * An object with no members gets its member after its comments, each kept.
   *
   * - On an indented line of its own after the last comment when the first
   *   comment sits on one, and otherwise compact, just before the `}`, so a
   *   line comment can't swallow it.
   *
   * - With no comments, the braces hold only white space, which goes.
   */
  if (last === undefined) {
    const lastComment = comments.at(-1);

    if (lastComment === undefined) {
      return `${text.slice(0, layout.open + 1)}${member}${text.slice(layout.close)}`;
    }

    const at = lead === undefined ? layout.close : lastComment.end;

    return `${text.slice(0, at)}${member}${text.slice(at)}`;
  }

  if (lead === undefined) {
    return `${text.slice(0, last.end)},${member}${text.slice(last.end)}`;
  }

  return appendOnNewLine({ end: last.end, member, text });
}
