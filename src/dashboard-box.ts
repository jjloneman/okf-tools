/*
 * The box before each row of the dashboard, which a signer checks to verify
 * that record: the one part of the issue a person may change without it
 * losing its trust.
 *
 * - A hidden comment after the box names the record, percent-encoded, so a
 *   check is tied to a path and not to the row's wording.
 *
 * - A line whose link or path shows another record than its hidden comment
 *   names is no box, so no one checks a row that reads as one record and
 *   verifies another. Which site and commit its link is to is checked where
 *   a check is judged, since only that knows the repo.
 *
 * - Only whole lines are read, and only their box may change, so a record's
 *   own text, which is escaped or indented, can't pass for one.
 */

import { formatOwnText } from "./draft-wording.ts";

/** A row with a box. */
type BoxLine = {
  /** Whether it's checked. @example false */
  isTicked: boolean;

  /** The record it names, from the repo root. @example "docs/a.md" */
  path: string;

  /**
   * The line after its box.
   *
   * @example
   * ```ts
   * "<!-- okf-box: docs%2Fa.md --> [A](https://…/docs/a.md) · …"
   * ```
   */
  rest: string;

  /** Where its link goes. @example "https://github.com/o/r/blob/e8da/a.md" */
  url: string;
};

/** A row with a box: its box, the record it names, and what it shows. */
const BOX_LINE =
  /^- \[(?<mark>[ Xx])\] (?<rest><!-- okf-box: (?<path>\S+) --> (?<row>.*))$/u;

/** A line break, GitHub's own or the one its edit form may save. */
const LINE_BREAK = /\r\n|\r|\n/u;

/** A title as a link's text, in which every bracket is escaped. */
const TITLE_LABEL = /^\[(?:\\.|[^\\\]])+\]/u;

/**
 * Percent-encode a path for a link, each name in it apart, the parentheses
 * that could end a Markdown link included.
 *
 * @example encodeLinkPath("docs/a (1).md")
 */
export function encodeLinkPath(path: string): string {
  return path
    .split("/")
    .map(encodeURIComponent)
    .join("/")
    .replaceAll("(", "%28")
    .replaceAll(")", "%29");
}

/**
 * Write what a row with a box opens with.
 *
 * - A path's `--` is encoded too, since it could end the hidden comment.
 *
 * @example `formatBox({ isTicked: false, path: "docs/a.md" })`
 */
export function formatBox(params: {
  /** Whether it's checked. @example false */
  isTicked: boolean;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;
}): string {
  const { isTicked, path } = params;
  const encoded = encodeURIComponent(path).replaceAll("--", "%2D%2D");

  return `- [${isTicked ? "x" : " "}] <!-- okf-box: ${encoded} --> `;
}

/**
 * Write what a row shows first: its record's title, linked, then its path,
 * or the path alone, linked, with no title.
 */
export function formatRowName(params: {
  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** Its title, escaped, if it has one. @example "How it works" */
  title: string | undefined;

  /** Its page. @example "https://github.com/o/r/blob/e8da/docs/a.md" */
  url: string;
}): string {
  const { path, title, url } = params;
  const code = formatOwnText(path);

  return title === undefined
    ? `[${code}](${url})`
    : `[${title}](${url}) · ${code}`;
}

/**
 * Whether one text is another with nothing changed but the rows' boxes, or
 * with nothing changed at all, whatever line breaks each was saved with.
 */
export function isBoxToggle(params: {
  /** The text after the edit. @example "## 📝 3 records to verify…" */
  after: string;

  /** The text before it. @example "## 📝 3 records to verify…" */
  before: string;
}): boolean {
  return untickBoxes(params.after) === untickBoxes(params.before);
}

/**
 * Whether a record's row links to a page, and to no other, in a text: no row
 * with a box for it, if a text holds two, may link elsewhere.
 */
export function isLinkedTo(params: {
  /** The text. @example "## 📝 3 records to verify…" */
  body: string;

  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** The page. @example "https://github.com/o/r/blob/e8da/docs/a.md" */
  url: string;
}): boolean {
  const { body, path, url } = params;

  return body.split(LINE_BREAK).every((line) => {
    const box = readBoxLine(line);

    return box?.path !== path || box.url === url;
  });
}

/** Read each row's box, by the record it names: whether it's checked. */
export function readBoxes(body: string): Map<string, boolean> {
  return new Map(
    body.split(LINE_BREAK).flatMap((line) => {
      const box = readBoxLine(line);

      return box === undefined ? [] : [[box.path, box.isTicked]];
    })
  );
}

/**
 * Read a line as a row with a box, or nothing when it isn't one: a path that
 * isn't valid percent-encoding, or a row that shows another record, is one no
 * run wrote.
 */
function readBoxLine(line: string): BoxLine | undefined {
  const { mark, path, rest, row } = BOX_LINE.exec(line)?.groups ?? {};

  if (path === undefined || rest === undefined || row === undefined) {
    return undefined;
  }

  try {
    const decoded = decodeURIComponent(path);
    const url = readRowUrl({ path: decoded, row });

    return url === undefined
      ? undefined
      : { isTicked: mark !== " ", path: decoded, rest, url };
  } catch {
    return undefined;
  }
}

/**
 * Read where a row links, or nothing when what it shows first, its path and
 * its link, isn't the record's.
 */
function readRowUrl(params: {
  /** The record, from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /** The row after its box. @example "[A](https://…/a.md) · `a.md` · …" */
  row: string;
}): string | undefined {
  const { path, row } = params;
  const code = formatOwnText(path);
  const codeLabel = `[${code}]`;
  const label = row.startsWith(codeLabel)
    ? codeLabel
    : TITLE_LABEL.exec(row)?.[0];
  const link = /^\((?<url>[^\s)]+)\) · /u.exec(row.slice(label?.length));
  const url = link?.groups?.url;

  return label !== undefined &&
    url?.endsWith(`/${encodeLinkPath(path)}`) === true &&
    (label === codeLabel || row.startsWith(`${label}(${url}) · ${code} · `))
    ? url
    : undefined;
}

/** Uncheck every row's box in a text, so two that differ only there match. */
function untickBoxes(body: string): string {
  return body
    .split(LINE_BREAK)
    .map((line) => {
      const box = readBoxLine(line);

      return box === undefined ? line : `- [ ] ${box.rest}`;
    })
    .join("\n");
}
