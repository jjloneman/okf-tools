/*
 * The seven kinds of HTML block CommonMark 0.31.2 reads (§4.6): what starts
 * each one, what ends it, and whether its text is kept as written.
 *
 * - `readBlockLines` in `src/markdown-blocks.ts` follows a block over its
 *   lines, and ends one early when its container ends.
 */

/**
 * How an HTML block starts, which says what ends it (§4.6).
 *
 * - `raw` is a `<pre>`, `<script>`, `<style>` or `<textarea>` tag, and ends
 *   at any of their closing tags.
 *
 * - `comment`, `instruction`, `declaration` and `cdata` are `<!--`, `<?`,
 *   `<!X` and `<![CDATA[`, each up to its own end.
 *
 * - `tag` is a block's tag, and `line` a whole line of any other one, which
 *   alone can't interrupt a paragraph; both end at a blank line.
 */
export type HtmlKind =
  "cdata" | "comment" | "declaration" | "instruction" | "line" | "raw" | "tag";

/** The tag names of CommonMark's first kind of HTML block. */
const RAW_TAGS = "pre|script|style|textarea";

/** The tag names of CommonMark's sixth kind of HTML block. */
const BLOCK_TAGS = [
  String.raw`address|article|aside|base|basefont|blockquote|body|caption`,
  String.raw`center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset`,
  String.raw`figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header`,
  String.raw`hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes`,
  String.raw`ol|optgroup|option|p|param|search|section|summary|table|tbody`,
  String.raw`td|tfoot|th|thead|title|tr|track|ul`,
].join("|");

/**
 * What starts each kind of HTML block, in the order CommonMark tries them,
 * so `</pre>` alone on a line is a `line`, as its reference parser reads it.
 */
const HTML_STARTS: readonly (readonly [HtmlKind, RegExp])[] = [
  ["raw", new RegExp(String.raw`^<(?:${RAW_TAGS})(?=[\s>]|$)`, "iu")],
  ["comment", /^<!--/u],
  ["instruction", /^<\?/u],
  ["declaration", /^<![a-z]/iu],
  ["cdata", /^<!\[CDATA\[/u],
  ["tag", new RegExp(String.raw`^<\/?(?:${BLOCK_TAGS})(?=\s|\/?>|$)`, "iu")],
  ["line", /^<\/?[a-z][\da-z-]*(?:\s[^<>]*)?\/?>\s*$/iu],
];

/**
 * What ends each kind of HTML block, on the line that holds it; a kind with
 * none ends at a blank line.
 */
const HTML_ENDS: Readonly<Partial<Record<HtmlKind, RegExp | string>>> = {
  cdata: "]]>",
  comment: "-->",
  declaration: ">",
  instruction: "?>",
  raw: new RegExp(`</(?:${RAW_TAGS})>`, "iu"),
};

/**
 * The kinds whose text a page shows as written or not at all, so it's read
 * as code is: no link or issue in it counts, and no space in it is layout.
 */
const VERBATIM_KINDS: ReadonlySet<HtmlKind> = new Set<HtmlKind>([
  "cdata",
  "declaration",
  "instruction",
  "raw",
]);

/**
 * Whether a kind of HTML block ends at a blank line.
 *
 * @example `endsAtBlankLine("tag")` // true
 */
export function endsAtBlankLine(kind: HtmlKind): boolean {
  return HTML_ENDS[kind] === undefined;
}

/**
 * Whether a line ends the HTML block it starts or sits in, as a comment's
 * `-->` does; one that ends at a blank line never ends on a line of its own.
 */
export function endsHtmlBlock(params: {
  /** How the block started. @example "comment" */
  kind: HtmlKind;

  /**
   * The line past its containers, since a quote's own `>` ends nothing.
   *
   * @example `"--> after"`
   */
  rest: string;
}): boolean {
  const { kind, rest } = params;
  const end = HTML_ENDS[kind];

  return typeof end === "string"
    ? rest.includes(end)
    : end?.test(rest) === true;
}

/**
 * Whether a kind of HTML block keeps its text as written, as code does.
 *
 * @example `isVerbatimHtml("raw")` // true
 */
export function isVerbatimHtml(kind: HtmlKind): boolean {
  return VERBATIM_KINDS.has(kind);
}

/**
 * Say how a line's text, its indentation apart, starts an HTML block, or
 * `undefined` when it starts none.
 *
 * @example `readHtmlBlockStart("<?php")` // "instruction"
 */
export function readHtmlBlockStart(rest: string): HtmlKind | undefined {
  return HTML_STARTS.find(([, start]) => start.test(rest))?.[0];
}
