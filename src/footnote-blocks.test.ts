import { describe, expect, test } from "vitest";

import { readFootnoteBlocks } from "./footnote-blocks.ts";

/** Read a body's definitions as their text, and its references' labels. */
function read(body: string): {
  /** Each definition, whole or continued. @example `["[^a]: A."]` */
  definitions: string[];

  /** Each reference's label, read at its offset. @example `["a"]` */
  references: string[];
} {
  const { definitions, references } = readFootnoteBlocks(body);

  return {
    definitions: definitions.map(
      ({ end, isWhole, start }) =>
        `${body.slice(start, end)}${isWhole ? "" : " (continued)"}`
    ),
    references: references.map(({ label, start }) =>
      body.slice(start, start + label.length)
    ),
  };
}

describe("readFootnoteBlocks", () => {
  test.each([
    {
      body: "One.[^a] Two.[^b]\n\n[^a]: A.\n[^b]: B.",
      definitions: ["[^a]: A.", "[^b]: B."],
      description: "definitions in a row, the last with no line break",
      references: ["a", "b"],
    },
    {
      body: "One.[^a]\r\n\r\n[^a]: A,\r\nstill [^b].\r\n",
      definitions: ["[^a]: A,\r\nstill [^b]."],
      description: "a definition that wraps, with a reference in it",
      references: ["a"],
    },
    {
      body: "[^a]: A.\n\n    More.\n\nThen.[^a]\n",
      definitions: ["[^a]: A. (continued)"],
      description: "a definition a later paragraph continues",
      references: ["a"],
    },
    {
      body: "[^a]: A.\n\nThen.\n  Indented.\n",
      definitions: ["[^a]: A."],
      description: "an indented line of another paragraph",
      references: [],
    },
    {
      body: "    code\n\nText\n[^a]: not a definition.\n",
      definitions: [],
      description: "a label inside a paragraph",
      references: ["a"],
    },
    {
      body: "`[^a]` and \\[^b]\n\n```md\n[^c]: C.\n```\n\n    [^d]: D.\n",
      definitions: [],
      description: "labels in code, and an escaped one",
      references: [],
    },
    {
      body: "<!--\n\n[^a]: A.\n-->\n",
      definitions: [],
      description: "a label in an HTML comment",
      references: ["a"],
    },
    {
      body: "",
      definitions: [],
      description: "an empty body",
      references: [],
    },
  ])("reads $description", ({ body, definitions, references }) => {
    // Given - a body, with footnotes in its prose, its code or neither

    // When - its footnotes are read
    const footnotes = read(body);

    // Then - each is a definition or a reference, at its own offset
    expect(footnotes).toStrictEqual({ definitions, references });
  });
});
