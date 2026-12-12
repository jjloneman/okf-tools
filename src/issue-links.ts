/*
 * The `issue-links` house rule, `H014`, and its fix: an issue a record's
 * body cites as `#N`, outside code, that no link there points to.
 *
 * - A link counts by its target alone, whatever its text, so a link to
 *   another repo's `#N` never counts.
 *
 * - The fix links each one reference-style, as `[#N]` with a `[#N]: <url>N`
 *   definition at the end of the record, so it needs no words only the
 *   record's author can write.
 *
 * - A `#N` inside an HTML tag or comment cites nothing, since it never
 *   shows as text.
 *
 * - The fix refuses a `#N` where the brackets it adds could change what the
 *   Markdown around it means, such as before a `(`, after a `\`, or inside
 *   an HTML block, since it can't tell that text's meaning for sure.
 *
 * - The fix refuses a record whose sign-off is current, since a change to
 *   its body would leave that sign-off counting for text it never saw.
 */
import type { CheckedFile, RuleHit } from "./check-engine.ts";
import type { Outcome } from "./outcome.ts";

import { readMarkdownLines } from "./markdown-lines.ts";
import { maskLinks, readLinkTargets, readParsed } from "./spec-readers.ts";
import { readCurrentEvents } from "./trust-rules.ts";

/** A `#N` in a record's body, outside code and links. */
type IssueMention = {
  /** Whether it's already in brackets, as `[#N]`. @example false */
  isBracketed: boolean;

  /** Its number, without leading zeros. @example "12" */
  issue: string;

  /** Its digits as written, which its link's label repeats. @example "012" */
  label: string;

  /** The 1-based line of the file it's on. @example 9 */
  line: number;

  /** The offset of its `#` in the file's text. @example 214 */
  offset: number;

  /**
   * Why linking it as `[#N]` could change what the text around it means.
   *
   * @example "a backslash escapes it"
   */
  risk: string | undefined;
};

/** What a record's body cites and links, as `issue-links` reads it. */
type IssueReading = {
  /**
   * The labels its reference definitions take, as Markdown compares them.
   *
   * @example `new Set(["#12", "spec"])`
   */
  definedLabels: ReadonlySet<string>;

  /** The issues a link points to under `url`. @example `new Set(["12"])` */
  linked: ReadonlySet<string>;

  /** Every `#N` it cites, in the order written. @example [] */
  mentions: readonly IssueMention[];
};

/** An autolink, `<scheme:…>`, and its target. */
const AUTOLINK = /<(?<target>[a-z][\d+.a-z-]*:[^\s<>]*)>/giu;

/**
 * A line indented as code: four columns or a tab, not opening a list item,
 * whose items may nest that deep.
 */
const CODE_INDENT = /^(?: {4}| {0,3}\t)(?!\s*(?:[*+-]|\d{1,9}[.)])(?:\s|$))/u;

/** An issue's number at the start of a link target's rest, and its end. */
const ISSUE_NUMBER = /^(?<number>\d+)(?:[#/?]|$)/u;

/**
 * An issue cited as `#N`, not inside a word, a path, an HTML entity, or a
 * reference to another repo's, such as `owner/repo#12`; emphasis such as
 * `_#12_` and a range such as `#12-#14` still cite it.
 */
const ISSUE_REFERENCE =
  /(?<![\dA-Za-z#&/])#(?<number>\d+)(?![\dA-Za-z]|-[\dA-Za-z])/gu;

/**
 * The start of a line up to where a link definition may begin: a block
 * quote's or a list item's markers, if any.
 */
const LINE_START = /^ *(?:(?:>|[*+-]|\d{1,9}[.)]) +)*$/u;

/**
 * A reference-style link definition, not a footnote's, with its label and
 * target.
 */
const LINK_DEFINITION =
  /^ {0,3}\[(?!\^)(?<label>[^\]]+)\]:\s*<?(?<target>[^\s>]+)/u;

/**
 * A reference-style link's text and label, `[text][label]`, or `[text][]`
 * with its text as its label, not text before a footnote's `[^label]`.
 */
const REFERENCE_LINK = /\[(?<text>[^\]]*)\]\[(?!\^)(?<label>[^\]]*)\]/gu;

/**
 * A shortcut reference link's label, `[label]`, which links only when the
 * record defines it.
 */
const SHORTCUT_LINK = /\[(?!\^)(?<label>[^\]]+)\](?![(:[])/gu;

/**
 * Report each issue a record's body cites as `#N`, outside code, that no
 * link in its body points to, once, on the line of its first mention.
 *
 * - A `#N` inside the text of an inline link, a reference-style link, or a
 *   shortcut link the record defines is linked already, to wherever it
 *   points.
 */
export function checkIssueLinks(params: {
  /**
   * The record to check.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /**
   * The URL an issue's number follows, ending in `/`.
   *
   * @example "https://github.com/o/r/issues/"
   */
  url: string;
}): RuleHit[] {
  const { file, url } = params;
  const { linked, mentions } = readIssues({ text: file.text, url });
  const reported = new Set<string>();

  return mentions.flatMap(({ issue, label, line }) => {
    if (linked.has(issue) || reported.has(issue)) {
      return [];
    }

    reported.add(issue);

    return [
      {
        line,
        message: `#${issue} isn't linked; link it as [#${label}], with [#${label}]: ${url}${issue} at the end of the record, which okf format does where it's safe`,
      },
    ];
  });
}

/**
 * Link each issue a record's body cites with no link, reference-style: wrap
 * each of its bare mentions as `[#N]`, and define `[#N]: <url>N` at the end
 * of the record, after any footnotes.
 *
 * - The definition takes `url` for a pull request too, since GitHub
 *   redirects an issue's URL to its pull request's.
 *
 * - It refuses when `[#N]` is defined already, as a link somewhere else,
 *   since Markdown would follow that definition, not the one added, and
 *   when a mention's brackets could change the text around it.
 *
 * - It refuses a record whose sign-off is current, which `okf touch` makes
 *   a draft again first.
 *
 * - It reads the result again, and refuses one that still leaves an issue
 *   unlinked, such as a definition that lands in a code block left open.
 */
export function linkIssues(params: {
  /**
   * The record, as `okf check` read it.
   *
   * @example `readCheckedFile({ … })`
   */
  file: CheckedFile;

  /**
   * The URL an issue's number follows, ending in `/`.
   *
   * @example "https://github.com/o/r/issues/"
   */
  url: string;
}): Outcome<string> {
  const { file, url } = params;
  const { definedLabels, linked, mentions } = readIssues({
    text: file.text,
    url,
  });
  const unlinked = mentions.filter(({ issue }) => !linked.has(issue));

  if (unlinked.length === 0) {
    return { isOk: true, value: file.text };
  }

  const parsed = readParsed(file);
  const [signOff] = parsed === undefined ? [] : readCurrentEvents(parsed);

  if (signOff !== undefined) {
    return {
      isOk: false,
      reason: `linking its issues would change the body under ${signOff.by}'s sign-off at ${signOff.at}; re-stamp it with okf touch, run okf format again, and sign it off again`,
    };
  }

  const taken = unlinked.find(({ label }) =>
    definedLabels.has(normalizeLabel(`#${label}`))
  );

  if (taken !== undefined) {
    return {
      isOk: false,
      reason: `[#${taken.label}] is defined already, as a link somewhere else; link #${taken.issue} by hand`,
    };
  }

  const risky = unlinked.find(({ risk }) => risk !== undefined);

  if (risky !== undefined) {
    return {
      isOk: false,
      reason: `#${risky.issue} on line ${String(risky.line)} can't be linked safely, since ${String(risky.risk)}; link it by hand`,
    };
  }

  let text = file.text;

  // Wrapping from the end keeps each earlier offset where it was read.
  for (const { isBracketed, label, offset } of [...unlinked].reverse()) {
    if (!isBracketed) {
      const end = offset + label.length + 1;

      text = [
        text.slice(0, offset),
        `[${text.slice(offset, end)}]`,
        text.slice(end),
      ].join("");
    }
  }

  const definitions = new Map(
    unlinked.map(({ issue, label }) => [label, `[#${label}]: ${url}${issue}`])
  );

  text = appendDefinitions({
    definitions: [...definitions]
      .sort(([left], [right]) => compareLabels(left, right))
      .map(([, definition]) => definition),
    text,
  });

  // The definitions go where the record ends, which may still be inside
  // code or a comment, so the result is read again to see that each links.
  const relinked = readIssues({ text, url }).linked;
  const missed = unlinked.find(({ issue }) => !relinked.has(issue));

  return missed === undefined
    ? { isOk: true, value: text }
    : {
        isOk: false,
        reason: `#${missed.issue} can't be linked at the end of the record, such as after a code block or a comment left open; link it by hand`,
      };
}

/**
 * Add reference definitions at the end of a text, after a blank line, since
 * a definition can't interrupt a paragraph, a footnote, or an HTML block.
 */
function appendDefinitions(params: {
  /** The definition lines, in order. @example ["[#12]: https://x/12"] */
  definitions: readonly string[];

  /** The record's text. @example "See [#12]." */
  text: string;
}): string {
  const { definitions, text } = params;
  const ending = text.includes("\r\n") ? "\r\n" : "\n";
  const kept = text.slice(0, findLineBreaksStart(text));

  return `${kept}${ending.repeat(2)}${definitions.join(ending)}${ending}`;
}

/** Compare two issue labels by their numbers, then as written. */
function compareLabels(left: string, right: string): number {
  return Number(left) - Number(right) || left.localeCompare(right);
}

/**
 * Count the brackets a text leaves open: how many more `[` than `]`, which
 * a later `]` closes.
 */
function countBrackets(text: string): number {
  return text.split("[").length - text.split("]").length;
}

/**
 * Find where the LF and CRLF line breaks that end a text start; a lone CR is
 * the text's, so it stays.
 *
 * - It walks back in linear time, since a regex such as `(?:\r?\n)+$`
 *   backtracks in quadratic time on a long run of blank lines inside a
 *   record, as CodeQL's `js/polynomial-redos` warns.
 */
function findLineBreaksStart(text: string): number {
  let index = text.length;

  while (text.charAt(index - 1) === "\n") {
    index -= text.charAt(index - 2) === "\r" ? 2 : 1;
  }

  return index;
}

/**
 * Say why wrapping a `#N` as `[#N]` could change what the text around it
 * means, or `undefined` when it can't.
 */
function findWrapRisk(params: {
  /** The line, with code blanked out. @example "See #12." */
  content: string;

  /** The offset just past its digits on the line. @example 7 */
  end: number;

  /** The offset of its `#` on the line. @example 4 */
  index: number;

  /**
   * Whether its line, as written, is indented as code.
   *
   * @example false
   */
  isCodeIndent: boolean;

  /** Whether it's inside HTML, a tag, a comment or a block. @example false */
  isHtml: boolean;

  /**
   * How many brackets that aren't a link's are open before it, from the
   * start of its paragraph.
   *
   * @example 0
   */
  openBrackets: number;
}): string | undefined {
  const { content, end, index, isCodeIndent, isHtml, openBrackets } = params;
  const before = content[index - 1];
  const after = content[end];

  if (isHtml) {
    return "it's inside HTML";
  }

  if (before === "\\") {
    return "a backslash escapes it";
  }

  if (before === "!") {
    return "the ! before it would make it an image";
  }

  if (before === "]") {
    return "the ] before it would make it a link's label";
  }

  // A footnote's `[^label]` is never a link's label.
  if (after === "(" || (after === "[" && content[end + 1] !== "^")) {
    return `the ${after} after it would join the link`;
  }

  if (after === ":" && LINE_START.test(content.slice(0, index))) {
    return "it would become a link definition";
  }

  if (isCodeIndent) {
    return "its line may be an indented code block";
  }

  // Brackets open before it may be a link's text, whose link a link inside
  // it would break.
  return openBrackets > 0
    ? "it's inside brackets, which may be a link's text"
    : undefined;
}

/** Normalize a link label as Markdown matches one: case and whitespace. */
function normalizeLabel(label: string): string {
  return label.trim().replaceAll(/\s+/gu, " ").toLowerCase();
}

/** Read an issue's digits as its number, without leading zeros. */
function readIssue(digits: string): string {
  return digits.replace(/^0+(?=\d)/u, "");
}

/** Read the issue a link target points to under one of `url`'s prefixes. */
function readIssueNumber(params: {
  /**
   * The URLs an issue's number may follow.
   *
   * @example `["https://github.com/o/r/issues/"]`
   */
  prefixes: readonly string[];

  /**
   * The link's target.
   *
   * @example "https://github.com/o/r/pull/12#discussion_r1"
   */
  target: string;
}): string | undefined {
  const { prefixes, target } = params;
  const prefix = prefixes.find((known) => target.startsWith(known));
  const issue =
    prefix === undefined
      ? undefined
      : ISSUE_NUMBER.exec(target.slice(prefix.length))?.groups?.number;

  return issue === undefined ? undefined : readIssue(issue);
}

/**
 * Read what a record's body cites as `#N` and what its links point to,
 * outside code and HTML: inline links, autolinks and reference definitions.
 *
 * - Its definitions are read first, since a shortcut link anywhere in the
 *   body links only when one defines its label.
 *
 * - Under a `url` ending in `issues/`, a link under its `pull/` twin counts
 *   too, since GitHub redirects an issue's URL and a pull request's to each
 *   other.
 */
function readIssues(params: {
  /** The record's text. @example "See #12." */
  text: string;

  /**
   * The URL an issue's number follows.
   *
   * @example "https://github.com/o/r/issues/"
   */
  url: string;
}): IssueReading {
  const { text, url } = params;
  const prefixes = url.endsWith("/issues/")
    ? [url, `${url.slice(0, -"issues/".length)}pull/`]
    : [url];
  const lines = readMarkdownLines(text).map((line) => ({
    ...line,
    markdown: line.isInHtmlBlock ? " ".repeat(line.inline.length) : line.inline,
  }));
  const definedLabels = new Set<string>();
  const linked = new Set<string>();
  const mentions: IssueMention[] = [];
  let openBrackets = 0;

  for (const { markdown } of lines) {
    const label = LINK_DEFINITION.exec(markdown)?.groups?.label;

    if (label !== undefined) {
      definedLabels.add(normalizeLabel(label));
    }
  }

  const isDefined = (label: string): boolean =>
    definedLabels.has(normalizeLabel(label));

  for (const {
    inline,
    isBlank,
    isInHtmlBlock,
    isInOpenTag,
    line,
    markdown,
    offset,
    raw,
  } of lines) {
    const definition = LINK_DEFINITION.exec(markdown)?.groups?.target;
    const targets = [
      ...readLinkTargets(markdown),
      ...[...markdown.matchAll(AUTOLINK)].map((match) =>
        match.slice(1).join("")
      ),
      ...(definition === undefined ? [] : [definition]),
    ];

    for (const target of targets) {
      const issue = readIssueNumber({ prefixes, target });

      if (issue !== undefined) {
        linked.add(issue);
      }
    }

    const prose =
      definition === undefined
        ? maskLinks(inline)
            .replaceAll(REFERENCE_LINK, (link, text: string, label: string) =>
              isDefined(label === "" ? text : label)
                ? " ".repeat(link.length)
                : link
            )
            .replaceAll(SHORTCUT_LINK, (link, label: string) =>
              isDefined(label) ? " ".repeat(link.length) : link
            )
        : "";

    for (const match of prose.matchAll(ISSUE_REFERENCE)) {
      const digits = match.slice(1).join("");
      const { index } = match;
      const end = index + match[0].length;
      const isBracketed = inline[index - 1] === "[" && inline[end] === "]";
      const start = isBracketed ? index - 1 : index;

      mentions.push({
        isBracketed,
        issue: readIssue(digits),
        label: digits,
        line,
        offset: offset + index,
        risk: findWrapRisk({
          content: inline,
          end: isBracketed ? end + 1 : end,
          index: start,

          // Code is blanked out of the line, so its indent is read from the
          // line as written.
          isCodeIndent: CODE_INDENT.test(raw),
          isHtml: isInHtmlBlock || isInOpenTag,
          openBrackets: openBrackets + countBrackets(prose.slice(0, start)),
        }),
      });
    }

    // A blank line ends a paragraph, and with it any link text left open.
    openBrackets = isBlank ? 0 : openBrackets + countBrackets(prose);
  }

  return { definedLabels, linked, mentions };
}
