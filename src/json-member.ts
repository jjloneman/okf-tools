/*
 * Write one top-level member of a JSON file by position, such as the `okf`
 * member of a `package.json`, or the `hooks` member of Claude Code's
 * `.claude/settings.json`, so the rest of the file keeps its text byte for
 * byte.
 *
 * - Only the member's value is replaced, or one member is added before the
 *   closing brace; every other key, escape, number, and line keeps its form.
 *
 * - The new value follows the file's own layout: its indent, its line
 *   breaks, and whether its arrays sit on one line.
 */

/** Where a top-level member's value sits in the text. */
type MemberSpan = {
  /**
   * The offset just past the value's last character.
   *
   * @example 42
   */
  end: number;

  /**
   * The member's key, unescaped.
   *
   * @example "okf"
   */
  key: string;

  /**
   * The offset of the value's first character.
   *
   * @example 30
   */
  start: number;
};

/** The top-level object's braces and members, by position. */
type ObjectLayout = {
  /**
   * The offset of the closing `}`.
   *
   * @example 80
   */
  close: number;

  /**
   * Each member, in order.
   *
   * @example `[{ end: 18, key: "name", start: 12 }]`
   */
  members: MemberSpan[];

  /**
   * The offset of the opening `{`.
   *
   * @example 0
   */
  open: number;
};

/**
 * Write a value as a top-level member of a JSON file's text.
 *
 * - The text must be valid JSON holding an object, as its reader has already
 *   checked; the last member with the key is the one replaced, as
 *   `JSON.parse` reads the last.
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
   * The member's new value.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  value: Record<string, unknown>;
}): string {
  const { key, text, value } = params;
  const layout = readObjectLayout(text);
  const indent = /^(?<indent>[ \t]+)\S/mu.exec(text)?.groups?.indent;
  const lineBreak = text.includes("\r\n") ? "\r\n" : "\n";

  const json =
    indent === undefined
      ? JSON.stringify(value)
      : formatValue({
          indent,
          isInline: /\[[^\n\]]*"[^\n\]]*\]/u.test(text),
          lineBreak,
          value,
        });

  const existing = layout.members.filter((member) => member.key === key).at(-1);

  if (existing !== undefined) {
    return `${text.slice(0, existing.start)}${json}${text.slice(existing.end)}`;
  }

  const name = JSON.stringify(key);
  const member =
    indent === undefined
      ? `${name}:${json}`
      : `${lineBreak}${indent}${name}: ${json}`;

  const last = layout.members.at(-1);

  // An empty object has no indented line, so its member is always compact.
  if (last === undefined) {
    return `${text.slice(0, layout.open + 1)}${member}${text.slice(layout.close)}`;
  }

  return `${text.slice(0, last.end)},${member}${text.slice(last.end)}`;
}

/**
 * Format a member's value one level in, one key per line.
 *
 * - An array of strings sits on one line when the file keeps its arrays on
 *   one line, as Prettier does, and one item per line otherwise.
 */
function formatValue(params: {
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

  /**
   * The member's keys and values.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  value: Record<string, unknown>;
}): string {
  const { indent, isInline, lineBreak, value } = params;
  const inner = indent.repeat(2);

  const lines = Object.entries(value).map(([key, item]) => {
    const json =
      isInline && isStringArray(item)
        ? `[${item.map((element) => JSON.stringify(element)).join(", ")}]`
        : JSON.stringify(item, undefined, indent).replaceAll(
            "\n",
            `${lineBreak}${inner}`
          );

    return `${inner}${JSON.stringify(key)}: ${json}`;
  });

  return `{${lineBreak}${lines.join(`,${lineBreak}`)}${lineBreak}${indent}}`;
}

/** Whether a value is an array of strings, which Prettier keeps on one line. */
function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

/**
 * Find the top-level object's braces, and each member's key and value span,
 * in valid JSON text.
 */
function readObjectLayout(text: string): ObjectLayout {
  const members: MemberSpan[] = [];
  let depth = 0;
  let open = 0;
  let close = text.length;
  let key: string | undefined;
  let start = 0;
  let isKeyNext = false;
  let index = 0;

  /** Record the member whose value ends before `offset`. */
  const finishMember = (offset: number): void => {
    if (key !== undefined) {
      members.push({
        end: start + text.slice(start, offset).trimEnd().length,
        key,
        start,
      });

      key = undefined;
    }
  };

  while (index < text.length) {
    const char = text.charAt(index);

    if (char === '"') {
      const end = skipString({ start: index, text });

      if (depth === 1 && isKeyNext) {
        key = JSON.parse(text.slice(index, end)) as string;
        isKeyNext = false;
      }

      index = end;
      continue;
    }

    if (depth === 1 && char === ":") {
      start = index + 1 + text.slice(index + 1).search(/\S/u);
    } else if (depth === 1 && char === ",") {
      finishMember(index);
      isKeyNext = true;
    } else if (char === "{" || char === "[") {
      if (depth === 0) {
        open = index;
        isKeyNext = true;
      }

      depth += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;

      if (depth === 0) {
        finishMember(index);
        close = index;
        break;
      }
    }

    index += 1;
  }

  return { close, members, open };
}

/** The offset just past the string literal that opens at `start`. */
function skipString(params: {
  /** The index of the opening quote. @example 12 */
  start: number;

  /** The JSON text. @example `{ "name": "a" }` */
  text: string;
}): number {
  const { start, text } = params;
  let index = start + 1;

  while (text.charAt(index) !== '"') {
    index += text.charAt(index) === "\\" ? 2 : 1;
  }

  return index + 1;
}
