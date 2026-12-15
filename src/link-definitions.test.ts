import { describe, expect, test } from "vitest";

import {
  compareLabelKeys,
  findUnsortedDefinition,
  sortLinkDefinitions,
} from "./link-definitions.ts";

/** A fabricated record's frontmatter, four lines, so its body starts on 5. */
const HEAD = "---\ntype: Decision\ntitle: 'A'\n---\n";

/** A fabricated record with this body. */
function withBody(lines: readonly string[]): string {
  return `${HEAD}${lines.join("\n")}`;
}

describe("compareLabelKeys", () => {
  test.each([
    {
      description: "a smaller number first",
      left: "#9",
      order: -1,
      right: "#10",
    },
    { description: "a larger number last", left: "#10", order: 1, right: "#9" },
    {
      description: "a number with leading zeros as its value",
      left: "#09",
      order: 0,
      right: "#9",
    },
    { description: "text by code unit", left: "B", order: -1, right: "a" },
    {
      description: "text after it by code unit",
      left: "b",
      order: 1,
      right: "a",
    },
    { description: "a digit before text", left: "1", order: -1, right: "a" },
    {
      description: "a shorter label it starts",
      left: "a",
      order: -1,
      right: "a1",
    },
    {
      description: "a longer label after it",
      left: "a1",
      order: 1,
      right: "a",
    },
    { description: "the same label", left: "#12", order: 0, right: "#12" },
    { description: "two empty labels", left: "", order: 0, right: "" },
  ])("orders $description", ({ left, order, right }) => {
    // When/Then - the order
    expect(compareLabelKeys(left, right)).toBe(order);
  });
});

describe("findUnsortedDefinition", () => {
  test("finds the first definition out of order, at its line", () => {
    // Given - a run whose third definition sorts before the second
    const text = withBody([
      "See [#9], [#10] and [a].",
      "",
      "[#9]: https://x.test/9",
      "[#10]: https://x.test/10",
      "[#2]: https://x.test/2",
      "[a]: https://x.test/a",
      "",
    ]);

    // When/Then - it, by its line in the record, and the label above it
    expect(findUnsortedDefinition(text)).toStrictEqual({
      label: "#2",
      line: 9,
      previous: "#10",
    });
  });

  test("reads a run after a quoted comment, which its quote ends", () => {
    // Given - a comment left open in a quote, then definitions
    const text = withBody([
      "> <!--",
      "",
      "[#10]: https://x.test/10",
      "[#9]: https://x.test/9",
      "",
    ]);

    // When/Then - the definition out of order
    expect(findUnsortedDefinition(text)?.label).toBe("#9");
  });

  test.each([
    {
      description: "a sorted run",
      lines: ["[#9]: https://x.test/9", "[#10]: https://x.test/10", ""],
    },
    {
      description: "labels that match as CommonMark matches them",
      lines: ["[a  B]: https://x.test/1", "[A b c]: https://x.test/2", ""],
    },
    { description: "a body with no definitions", lines: ["Text.", ""] },
    {
      description: "definitions above the body's last block",
      lines: ["[b]: https://x.test/b", "[a]: https://x.test/a", "", "Text."],
    },
    {
      description: "a run ended by a footnote definition",
      lines: ["[b]: https://x.test/b", "[a]: https://x.test/a", "[^1]: Note."],
    },
    {
      description: "lines that continue a paragraph",
      lines: ["Text", "[b]: https://x.test/b", "[a]: https://x.test/a"],
    },
    {
      description: "lines in a fenced code block left open",
      lines: ["```", "[b]: https://x.test/b", "[a]: https://x.test/a"],
    },
    {
      description: "a run ended by a definition over two lines",
      lines: ["[b]: https://x.test/b", "[a]:", "  https://x.test/a"],
    },
    {
      description: "indented lines",
      lines: [" [b]: https://x.test/b", " [a]: https://x.test/a"],
    },
  ])("finds nothing in $description", ({ lines }) => {
    // When/Then - nothing out of order
    expect(findUnsortedDefinition(withBody(lines))).toBeUndefined();
  });

  test("reads a file with no frontmatter from its first line", () => {
    // Given - definitions out of order, from line 1
    const text = "[b]: https://x.test/b\n[a]: https://x.test/a\n";

    // When/Then - the second, on line 2
    expect(findUnsortedDefinition(text)).toStrictEqual({
      label: "a",
      line: 2,
      previous: "b",
    });
  });
});

describe("sortLinkDefinitions", () => {
  test("sorts the run by label, [#9] before [#10]", () => {
    // Given - a body ending in definitions out of order
    const text = withBody([
      "See [#10], [#9] and [a].",
      "",
      "[a]: https://x.test/a",
      "[#10]: https://x.test/10",
      "[#9]: <https://x.test/9>",
      "",
    ]);

    // When - sorting them
    const sorted = sortLinkDefinitions(text);

    // Then - in order, the rest as it was
    expect(sorted).toStrictEqual({
      isOk: true,
      value: withBody([
        "See [#10], [#9] and [a].",
        "",
        "[#9]: <https://x.test/9>",
        "[#10]: https://x.test/10",
        "[a]: https://x.test/a",
        "",
      ]),
    });
  });

  test("joins a run split by blank lines", () => {
    // Given - a sorted run with a blank line inside it
    const text = withBody([
      "Text.",
      "",
      "[#9]: https://x.test/9",
      "",
      "[#10]: https://x.test/10",
      "",
    ]);

    // When - sorting it
    const sorted = sortLinkDefinitions(text);

    // Then - one run, the blank line dropped
    expect(sorted).toStrictEqual({
      isOk: true,
      value: withBody([
        "Text.",
        "",
        "[#9]: https://x.test/9",
        "[#10]: https://x.test/10",
        "",
      ]),
    });
  });

  test("leaves a footnote definition and everything above the run in place", () => {
    // Given - definitions above a paragraph, a footnote, then the run
    const lines = [
      "[z]: https://x.test/z",
      "[y]: https://x.test/y",
      "",
      "Text.[^1]",
      "",
      "[^1]: Note.",
      "",
      "[#10]: https://x.test/10",
      "[#9]: https://x.test/9",
      "",
    ];

    // When - sorting them
    const sorted = sortLinkDefinitions(withBody(lines));

    // Then - only the run sorted
    expect(sorted).toStrictEqual({
      isOk: true,
      value: withBody([
        ...lines.slice(0, -3),
        "[#9]: https://x.test/9",
        "[#10]: https://x.test/10",
        "",
      ]),
    });
  });

  test.each([
    { description: "a body with no run", lines: ["Text.", ""] },
    {
      description: "a run of one",
      lines: ["Text.", "", "[a]: https://x.test/a"],
    },
    {
      description: "a sorted run with no blank lines inside it",
      lines: ["[a]: https://x.test/a", "[b]: https://x.test/b"],
    },
    {
      description: "a run in an open fenced code block",
      lines: ["```", "[b]: https://x.test/b", "[a]: https://x.test/a", ""],
    },
  ])("leaves $description as it is", ({ lines }) => {
    // Given - the record
    const text = withBody(lines);

    // When/Then - the same text
    expect(sortLinkDefinitions(text)).toStrictEqual({
      isOk: true,
      value: text,
    });
  });

  test("gives a last line moved off the end a line break", () => {
    // Given - a run out of order whose last line has no line break
    const text = withBody(["[b]: https://x.test/b", "[a]: https://x.test/a"]);

    // When - sorting it
    const sorted = sortLinkDefinitions(text);

    // Then - each line ends in one, as a formatter writes it
    expect(sorted).toStrictEqual({
      isOk: true,
      value: withBody(["[a]: https://x.test/a", "[b]: https://x.test/b", ""]),
    });
  });

  test("keeps CRLF line breaks", () => {
    // Given - a record written with CRLF, its run out of order
    const text = `${HEAD.replaceAll("\n", "\r\n")}Text.\r\n\r\n[b]: https://x.test/b\r\n[a]: https://x.test/a\r\n`;

    // When - sorting it
    const sorted = sortLinkDefinitions(text);

    // Then - sorted, each line break as it was
    expect(sorted).toStrictEqual({
      isOk: true,
      value: `${HEAD.replaceAll("\n", "\r\n")}Text.\r\n\r\n[a]: https://x.test/a\r\n[b]: https://x.test/b\r\n`,
    });
  });

  test.each([
    {
      description: "a label defined twice",
      lines: ["[b]: https://x.test/b", "[a]: x", "[a]: x", ""],
      reason:
        "a label is defined twice at the end of the body, and CommonMark keeps the first, so sorting would change a link; remove one by hand",
    },
    {
      description: "a label defined twice, spelled apart",
      lines: [
        "[c]: https://x.test/c",
        "[A  b]: https://x.test/1",
        "[a b]: https://x.test/2",
        "",
      ],
      reason:
        "a label is defined twice at the end of the body, and CommonMark keeps the first, so sorting would change a link; remove one by hand",
    },
    {
      description: "definitions with titles",
      lines: [
        '[b]: https://x.test/b "Bee"',
        "[a]: https://x.test/a 'Ay'",
        "[c]: https://x.test/c (See)",
        "",
      ],
      reason:
        "sorting the definitions at the end of the body would move a title, which counts as text, so the record would need signing off again; sort them by hand",
    },
  ])("refuses $description", ({ lines, reason }) => {
    // When/Then - refused, with why
    expect(sortLinkDefinitions(withBody(lines))).toStrictEqual({
      isOk: false,
      reason,
    });
  });
});
