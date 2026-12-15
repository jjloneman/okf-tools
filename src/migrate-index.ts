/*
 * The plan for a bundle's root `index.md`: the `okf_version` it declares, the
 * v0.3 it's moved to, and the `title` and `description` filled in from its
 * first heading and the paragraph after it.
 */

import { isMap, isScalar } from "yaml";

import type { MigrateNote } from "./migrate-plan.ts";
import type { Outcome } from "./outcome.ts";

import { splitFrontmatter } from "./frontmatter/fence.ts";
import {
  describeYamlErrors,
  isPlaced,
  parseFrontmatter,
} from "./frontmatter/shared.ts";
import { writeOverEmpty } from "./frontmatter/text-edit.ts";
import {
  isBlank,
  isEmptyScalar,
  isNullScalar,
  readFilledText,
} from "./frontmatter/values.ts";
import { maskCode } from "./markdown-code.ts";
import {
  findBodyStart,
  type MaskedLine,
  splitMaskedLines,
} from "./markdown.ts";
import {
  ANCHORS_REFUSAL,
  applyEdits,
  checkFrontmatter,
  type Edit,
  type FilePlan,
  hasAnchors,
  type IntendedChange,
} from "./migrate-edits.ts";
import { SUPPORTED_SPEC_VERSION } from "./version.ts";

/** The keys a bundle-root `index.md` declares the bundle with. */
const BUNDLE_KEYS = {
  description: "description",
  title: "title",
  version: "okf_version",
} as const;

/** A line that opens a block other than a paragraph: no description there. */
const BLOCK_START = new RegExp(
  String.raw`^ {0,3}(?:[#<>|]|[*+-](?:[\t ]|$)|\d{1,9}[.)](?:[\t ]|$)|` +
    "`{3}|" +
    String.raw`~{3}|\[[^\]]*\]:)`,
  "u"
);

/** An ATX heading: its text, without the closing `#`s. */
const HEADING =
  /^ {0,3}#{1,6}[\t ]+(?<text>.*?)(?:[\t ]+#+)?[\t ]*$|^ {0,3}#{1,6}[\t ]*$/u;

/** A version as `<major>.<minor>`. */
const VERSION = /^(?<major>\d+)\.(?<minor>\d+)$/u;

/**
 * Compare two `<major>.<minor>` versions.
 *
 * @returns below `0`, `0`, or above `0`, or `undefined` when either isn't one.
 */
export function compareVersions(params: {
  /** The first version, as `<major>.<minor>`. @example "0.2" */
  left: string;

  /** The second version, as `<major>.<minor>`. @example "0.3" */
  right: string;
}): number | undefined {
  const left = VERSION.exec(params.left)?.groups;
  const right = VERSION.exec(params.right)?.groups;

  if (left === undefined || right === undefined) {
    return undefined;
  }

  return (
    Number(left.major) - Number(right.major) ||
    Number(left.minor) - Number(right.minor)
  );
}

/**
 * Plan a bundle-root `index.md`: declare v0.3, and fill in a missing `title`
 * and `description` from its first heading and the paragraph after it.
 */
export function planIndex(params: {
  /** The index's path from the repo root. @example "docs/decisions/index.md" */
  indexPath: string;

  /** The index's text as read. @example `"# Decisions\n"` */
  text: string;
}): FilePlan {
  const { indexPath, text } = params;
  const block = splitFrontmatter(text);
  const doc = parseFrontmatter(block?.text ?? "");
  const lineBreak = block?.lineBreak ?? (text.includes("\r\n") ? "\r\n" : "\n");
  const notes: MigrateNote[] = [];
  const intended: IntendedChange[] = [
    { keys: [BUNDLE_KEYS.version], value: SUPPORTED_SPEC_VERSION },
  ];
  const edits: Edit[] = [];
  const versionLine = `${BUNDLE_KEYS.version}: "${SUPPORTED_SPEC_VERSION}"${lineBreak}`;
  const versionNode = doc.get(BUNDLE_KEYS.version, true);

  if (hasAnchors(doc)) {
    return {
      edits: [],
      notes: [
        { filePath: indexPath, level: "blocked", message: ANCHORS_REFUSAL },
      ],
    };
  }

  // `readDeclaredVersion` already refused any other shape.
  if (isScalar(versionNode) && isPlaced(versionNode) && block !== undefined) {
    const edit = writeOverEmpty({
      node: versionNode,
      text: block.text,
      value: `"${SUPPORTED_SPEC_VERSION}"`,
    });

    edits.push({
      end: block.start + edit.end,
      start: block.start + edit.start,
      text: edit.text,
    });
  }

  const bodyStart = findBodyStart(text);
  const body = text.slice(bodyStart);
  const lines = splitMaskedLines({ body, masked: maskCode(body) });

  // Code is masked only to find the heading; the values keep it.
  const headingLine = lines.findIndex(({ masked }) => HEADING.test(masked));
  const heading = lines[headingLine]?.content;
  const added: string[] = [];

  for (const key of [BUNDLE_KEYS.title, BUNDLE_KEYS.description] as const) {
    if (doc.has(key)) {
      const existing = doc.get(key, true);

      // A title or description of only whitespace is as empty (§11.2).
      if (
        isBlank(existing) ||
        (isScalar(existing) && readFilledText(existing) === undefined)
      ) {
        notes.push({
          filePath: indexPath,
          level: "check",
          message: `has an empty ${key}; fill it in by hand`,
        });
      }

      continue;
    }

    const value =
      heading === undefined
        ? undefined
        : readBundleValue({ heading, headingLine, key, lines });

    if (value === undefined || value === "") {
      notes.push({
        filePath: indexPath,
        level: "check",
        message: `${describeMissing({ hasHeading: heading !== undefined, key })}; add ${key} to its frontmatter by hand`,
      });

      continue;
    }

    added.push(`${key}: ${JSON.stringify(value)}${lineBreak}`);
    intended.push({ keys: [key], value });

    notes.push({
      filePath: indexPath,
      level: "filled",
      message: `${key} filled in as ${JSON.stringify(value)}`,
    });
  }

  if (block === undefined) {
    edits.push({
      end: bodyStart,
      start: bodyStart,
      text: `---${lineBreak}${versionLine}${added.join("")}---${lineBreak}`,
    });
  } else {
    const prepend = isScalar(versionNode) ? "" : versionLine;

    if (block.start === block.end) {
      edits.push({
        end: block.start,
        start: block.start,
        text: `${prepend}${added.join("")}`,
      });
    } else {
      edits.push(
        { end: block.start, start: block.start, text: prepend },
        { end: block.end, start: block.end, text: added.join("") }
      );
    }
  }

  const real = edits.filter(
    (edit) => edit.text !== "" || edit.end > edit.start
  );
  const problem = checkFrontmatter({
    after: applyEdits({ edits: real, text }),
    before: text,
    intended,
  });

  return problem === undefined
    ? { edits: real, notes }
    : {
        edits: [],
        notes: [
          {
            filePath: indexPath,
            level: "blocked",
            message: `can't be migrated: ${problem}`,
          },
        ],
      };
}

/**
 * Read the `okf_version` a bundle-root `index.md` declares.
 *
 * @returns the version, `undefined` for none, or why it can't be read.
 */
export function readDeclaredVersion(text: string): Outcome<string | undefined> {
  const block = splitFrontmatter(text);

  if (block === undefined) {
    return { isOk: true, value: undefined };
  }

  const doc = parseFrontmatter(block.text);

  if (
    describeYamlErrors(doc) !== undefined ||
    (doc.contents !== null && !isMap(doc.contents))
  ) {
    return {
      isOk: false,
      reason: "has frontmatter that isn't a valid YAML mapping",
    };
  }

  const node = doc.get(BUNDLE_KEYS.version, true);

  // A null or empty version declares none (§11.2); a block scalar is refused
  // below, since the edit can't replace one that spans lines.
  if (node === undefined || (isScalar(node) && isEmptyScalar(node))) {
    return { isOk: true, value: undefined };
  }

  // A tagged null or empty, such as `!!null ~`, is refused too, since the
  // edit would keep its tag in front of the new version.
  return isScalar(node) &&
    !isNullScalar(node) &&
    typeof node.value === "string" &&
    node.value !== "" &&
    node.type !== "BLOCK_FOLDED" &&
    node.type !== "BLOCK_LITERAL"
    ? { isOk: true, value: node.value }
    : {
        isOk: false,
        reason:
          'has an okf_version that isn\'t a single quoted or plain version, such as "0.2"',
      };
}

/** Say why a bundle's `title` or `description` couldn't be filled in. */
function describeMissing(params: {
  /** Whether the index has a first heading at all. @example false */
  hasHeading: boolean;

  /** Which bundle key couldn't be filled in. @example "title" */
  key: "description" | "title";
}): string {
  const { hasHeading, key } = params;

  if (!hasHeading) {
    return `has no heading to take a ${key} from`;
  }

  return key === BUNDLE_KEYS.title
    ? "has an empty first heading to take a title from"
    : "has no paragraph after its first heading to take a description from";
}

/**
 * Read a description from an index body: the paragraph right after its first
 * heading, on one line.
 *
 * @returns the text, or `undefined` when the heading isn't followed by one.
 */
function findDescription(params: {
  /** The index of the first heading among `lines`. @example 2 */
  headingLine: number;

  /**
   * The index body's lines.
   *
   * @example `[{ content: "# A", ending: "\n", masked: "# A" }]`
   */
  lines: readonly MaskedLine[];
}): string | undefined {
  const { headingLine, lines } = params;
  const paragraph: string[] = [];

  // Read as written: a fence's lines are masked blank, which would skip it.
  for (const { content } of lines.slice(headingLine + 1)) {
    if (content.trim() === "") {
      if (paragraph.length > 0) {
        break;
      }

      continue;
    }

    if (BLOCK_START.test(content)) {
      break;
    }

    paragraph.push(content.trim());
  }

  const text = paragraph.join(" ");

  return text === "" ? undefined : text;
}

/**
 * Read a bundle's `title` from an index body's first heading, or its
 * `description` from the paragraph after it.
 *
 * @returns the text, or `undefined` when there's none to take.
 */
function readBundleValue(params: {
  /** The first heading's line, as written. @example "# Decisions" */
  heading: string;

  /** The index of the first heading among `lines`. @example 2 */
  headingLine: number;

  /** Which bundle key to read. @example "title" */
  key: "description" | "title";

  /**
   * The index body's lines.
   *
   * @example `[{ content: "# A", ending: "\n", masked: "# A" }]`
   */
  lines: readonly MaskedLine[];
}): string | undefined {
  const { heading, headingLine, key, lines } = params;

  return key === BUNDLE_KEYS.title
    ? HEADING.exec(heading)?.groups?.text?.trim()
    : findDescription({ headingLine, lines });
}
