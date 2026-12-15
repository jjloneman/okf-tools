/*
 * The OKF spec okf-tools follows, which `okf spec` prints: the verbatim copy
 * in `spec/SPEC.md` that ships in the package, and the pure reading of its
 * numbered sections.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { maskFences } from "./markdown-code.ts";
import { describeError } from "./output.ts";

/** A numbered heading in the spec, outside any fenced code block. */
export type SpecHeading = {
  /**
   * The section's number or appendix letter, uppercased.
   *
   * @example "5.2"
   */
  id: string;

  /**
   * The heading's level, its count of `#`.
   *
   * @example 3
   */
  level: number;

  /**
   * The heading's line index in the spec, from 0.
   *
   * @example 296
   */
  line: number;
};

/** A section's text, or why there's none. */
export type SpecSectionResult =
  | {
      /**
       * Always `false` on a failure.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why, as one line for the person who asked.
       *
       * @example "The spec has no section 14; its sections are 1, 2, …"
       */
      reason: string;
    }
  | {
      /**
       * Always `true` on an answer.
       *
       * @example true
       */
      isOk: true;

      /**
       * The section's lines, from its heading to the line before the next
       * heading of the same or a higher level, without the blank lines and
       * thematic break, such as `---`, that end it.
       *
       * @example `"## 7. Actor convention\n\n…"`
       */
      text: string;
    };

/** The spec's text, or why it couldn't be read. */
export type SpecTextResult =
  | {
      /**
       * Always `false` on a failure.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why, as one line for the person who asked.
       *
       * @example "Couldn't read the spec at /pkg/spec/SPEC.md: ENOENT…;
       *   reinstall okf-tools."
       */
      reason: string;
    }
  | {
      /**
       * Always `true` on an answer.
       *
       * @example true
       */
      isOk: true;

      /**
       * The spec, as the file holds it.
       *
       * @example `"# Open Knowledge Format (OKF)\n…"`
       */
      text: string;
    };

/**
 * Where the spec's copy is in the installed package: one folder up from this
 * module, in `src/` and in `dist/` alike, as `package.json` is for
 * `readPackageVersion`.
 */
export const SPEC_URL: URL = new URL("../spec/SPEC.md", import.meta.url);

/** An ATX heading: its `#`s and its text. */
const HEADING_PATTERN = /^(?<marks>#{1,6})[\t ]+(?<title>.*)$/u;

/** A numbered heading's id, such as `5.2` in `### 5.2 Trust`. */
const NUMBERED_TITLE_PATTERN = /^(?<id>\d+(?:\.\d+)*)\.?[\t ]/u;

/** An appendix heading's id, such as `A` in `## Appendix A: …`. */
const APPENDIX_TITLE_PATTERN =
  /^Appendix[\t ]+(?<id>[A-Z](?:\.\d+)*)(?::|[\t ]|$)/iu;

/** An appendix subsection's id, such as `B.1` in `### B.1 Breaking…`. */
const LETTERED_TITLE_PATTERN = /^(?<id>[A-Z](?:\.\d+)+)\.?[\t ]/u;

/**
 * A line a section ends with that belongs between sections: a blank line, or
 * the thematic break, such as `---`, the spec puts before each top-level
 * section.
 */
const TRAILING_LINE_PATTERN = /^(?:-{3,}|\*{3,}|_{3,})?$/u;

/**
 * Find a section of the spec by its id.
 *
 * @returns the section's text, or why there's no such section.
 */
export function findSpecSection(params: {
  /** The section's normalized id. @example "7" */
  id: string;

  /** The spec's text. @example `"# Open Knowledge Format (OKF)\n…"` */
  text: string;
}): SpecSectionResult {
  const { id, text } = params;
  const lines = text.split("\n");
  const headings = listHeadings(text);
  const index = headings.findIndex((heading) => heading.id === id);
  const heading = headings[index];

  if (heading === undefined) {
    const topIds = headings
      .filter(({ id: headingId }) => !headingId.includes("."))
      .map(({ id: headingId }) => headingId);

    return {
      isOk: false,
      reason: `The spec has no section ${id}; its sections are ${topIds.join(", ")}, and their numbered subsections.`,
    };
  }

  const next = headings
    .slice(index + 1)
    .find(({ level }) => level <= heading.level);
  const section = lines.slice(heading.line, next?.line ?? lines.length);
  const trailing = [...section]
    .reverse()
    .findIndex((line) => !TRAILING_LINE_PATTERN.test(line.trim()));

  return {
    isOk: true,
    text: section.slice(0, section.length - trailing).join("\n"),
  };
}

/**
 * List the spec's numbered and appendix headings, skipping every line inside
 * a fenced code block, whose `# Schema` lines are part of an example.
 *
 * @param text - The spec's text.
 */
export function listHeadings(text: string): SpecHeading[] {
  return maskFences(text)
    .split("\n")
    .flatMap((content, line) => {
      const heading = readHeading(content);

      return heading === undefined ? [] : [{ ...heading, line }];
    });
}

/**
 * Read the spec's copy.
 *
 * @param url - The copy's file, the installed package's when left out.
 * @returns its text, or why it couldn't be read.
 */
export function readSpecText(url: URL = SPEC_URL): SpecTextResult {
  try {
    return { isOk: true, text: readFileSync(url, "utf8") };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read the spec at ${fileURLToPath(url)}: ${describeError(error)}; reinstall okf-tools.`,
    };
  }
}

/**
 * Read a line as a numbered or appendix heading.
 *
 * @param text - The line, without its line break.
 * @returns its id and level, or `undefined` for any other line.
 */
function readHeading(text: string): Omit<SpecHeading, "line"> | undefined {
  const groups = HEADING_PATTERN.exec(text)?.groups;

  if (groups === undefined) {
    return undefined;
  }

  const { marks = "", title = "" } = groups;
  const id =
    NUMBERED_TITLE_PATTERN.exec(title)?.groups?.id ??
    APPENDIX_TITLE_PATTERN.exec(title)?.groups?.id ??
    LETTERED_TITLE_PATTERN.exec(title)?.groups?.id;

  return id === undefined
    ? undefined
    : { id: id.toUpperCase(), level: marks.length };
}
