import { describe, expect, test } from "vitest";

import {
  isTrivialEdit,
  isTrivialRecordEdit,
  normalizeBody,
} from "./trivial-edit.ts";

describe("isTrivialEdit", () => {
  test.each([
    {
      after: "One line,\nwrapped.\n",
      before: "One line, wrapped.\n",
      description: "a paragraph re-wrapped",
    },
    {
      after: "A.\r\n\r\nB.\r\n",
      before: "A.\n\n\n\nB.   \n",
      description: "line endings, blank lines and trailing spaces",
    },
    {
      after: "See [the record](sub/a.md).\n",
      before: "See [the record](a.md).\n",
      description: "an inline link's target repaired",
    },
    {
      after: "See ![the chart](< new/c.png >).\n",
      before: "See ![the chart](c.png).\n",
      description: "an image's target repaired",
    },
    {
      after: "See [the record][a].\n\n[a]: sub/a.md\n",
      before: "See [the record][a].\n\n[a]: a.md\n",
      description: "a definition's target repaired",
    },
    {
      after: "Settled in [#10].\n\n[#10]: https://github.com/o/r/issues/10\n",
      before: "Settled in #10.\n",
      description: "an issue linked, as okf format links one",
    },
    {
      after:
        "[#1]:\n  https://example.com/1\n[#2]: <https://example.com/2> 'Two'\n",
      before: "'Two'\n",
      description: "definitions, one wrapped onto its next line",
    },
    {
      after: "Some text.\n\n[a]: b.md\n[c]: d.md\n",
      before: "Some text.\n\n[a]:\n  a.md\n[c]: c.md\n",
      description: "definitions in a row, after a paragraph, repaired",
    },
    {
      after: "## Links\n[a]: sub/a.md\n",
      before: "## Links\n[a]: a.md\n",
      description: "a definition right after a heading repaired",
    },
    {
      after: "A claim.[^x]\n",
      before: "A claim.[^x]\n",
      description: "nothing changed beside a footnote",
    },
    {
      after: "See [the record](a.md).\n",
      before: "See [the record].\n\n[the record]: a.md\n",
      description: "a reference link made inline",
    },
    {
      after: "_It_ is **settled**.\n",
      before: "*It* is __settled__.\n",
      description: "emphasis delimiters swapped",
    },
    {
      after: "- one\n  - two\n",
      before: "* one\n  + two\n",
      description: "bullet markers swapped",
    },
    {
      after: "# Title\n\n## Part\n",
      before: "Title\n=====\n\nPart\n---\n",
      description: "setext headings written as ATX",
    },
    {
      after: "A.\n\n---\n\nB.\n",
      before: "A.\n\n* * *\n\nB.\n",
      description: "a thematic break rewritten",
    },
    {
      after: "| a | b |\n| :-- | --: |\n| 1 | 2 |\n",
      before: "|a|b|\n|:-----|-----:|\n|1|2|\n",
      description: "a table padded",
    },
    {
      after: "A_b \\* c\\\nd.\n",
      before: "A\\_b \\* c\nd.\n",
      description: "an escape and a hard break",
    },
    {
      after: "> A quote,\n> wrapped.\n",
      before: "> A quote, wrapped.\n",
      description: "a blockquote re-wrapped",
    },
    {
      after: "Run `okf  check`.\n",
      before: "Run `okf check`.\n",
      description: "whitespace in inline code",
    },
    {
      after: "```ts\nrun();   \n```\n",
      before: "```ts\nrun();\n```\n",
      description: "trailing whitespace in fenced code",
    },
  ])("says yes for $description", ({ after, before }) => {
    // Given - two bodies that differ only by a trivial edit

    // When - comparing them
    const isTrivial = isTrivialEdit({ after, before });

    // Then - the edit is trivial
    expect(isTrivial).toBe(true);
  });

  test.each([
    {
      after: "It holds.\n",
      before: "It doesn't hold.\n",
      description: "a word changed",
    },
    {
      after: "nothing\n",
      before: "no thing\n",
      description: "two words joined",
    },
    {
      after: "Use `my_var`.\n",
      before: "Use `myvar`.\n",
      description: "a delimiter in inline code",
    },
    {
      after: "Set `a*b`.\n",
      before: "Set `a**b`.\n",
      description: "a star in inline code",
    },
    {
      after: "snakecase\n",
      before: "snake_case\n",
      description: "a delimiter inside a word",
    },
    {
      after: "A * B\n",
      before: "A B\n",
      description: "a star alone between spaces",
    },
    {
      after: "```yaml\na:\n  b: 1\n```\n",
      before: "```yaml\na:\nb: 1\n```\n",
      description: "indentation in fenced code",
    },
    {
      after: "### Part\n",
      before: "## Part\n",
      description: "a heading's level",
    },
    {
      after: "A claim.[^a]\n\n[^a]: The source.\n",
      before: "A claim.\n",
      description: "a footnote added",
    },
    {
      after: "A claim.[^b]\n",
      before: "A claim.[^a]\n",
      description: "a footnote's label changed",
    },
    {
      after: "See <https://b.example>.\n",
      before: "See <https://a.example>.\n",
      description: "an autolink's URL",
    },
    {
      after: '[See](a.md "the new one").\n',
      before: '[See](a.md "the old one").\n',
      description: "a link's title",
    },
    {
      after: "following #92: yes it holds\n",
      before: "following\n[#92]: no it holds\n",
      description: "a line that only looks like a definition",
    },
    {
      after: "- one\n",
      before: "1. one\n",
      description: "an ordered list made a bullet list",
    },
    {
      after: "See [a][`k`] and `y`.\n",
      before: "See [a][`k`] and `x`.\n",
      description: "inline code after a label that holds code",
    },
    {
      after: "Some text\n[a]: y.md\n",
      before: "Some text\n[a]: x.md\n",
      description: "a definition-shaped line inside a paragraph",
    },
    {
      after: "A claim.[^x][^z]\n",
      before: "A claim.[^x][^y]\n",
      description: "a second footnote reference changed",
    },
    {
      after: '[a]: a.md "New"\n',
      before: '[a]: a.md "Old"\n',
      description: "a definition's title",
    },
    {
      after: "```\na\nb\n```\n",
      before: "```\na\n\nb\n```\n",
      description: "a blank line inside fenced code",
    },
    {
      after: "a\uE000  b\n",
      before: "a\uE000 b\n",
      description: "whitespace in text that holds the code mark",
    },
  ])("says no for $description", ({ after, before }) => {
    // Given - two bodies with a meaningful difference

    // When - comparing them
    const isTrivial = isTrivialEdit({ after, before });

    // Then - the edit counts
    expect(isTrivial).toBe(false);
  });
});

describe("isTrivialRecordEdit", () => {
  test("says yes for a trivial body edit under the same frontmatter", () => {
    // Given - one record before and after a link repair
    const before = "---\ntype: Decision\n---\n\nSee [a](a.md).\n";
    const after = "---\ntype: Decision\n---\n\nSee [a](sub/a.md).\n";

    // When - comparing them
    const isTrivial = isTrivialRecordEdit({ after, before });

    // Then - the edit is trivial
    expect(isTrivial).toBe(true);
  });

  test("says no when the frontmatter differs", () => {
    // Given - the same body under two titles
    const before = "---\ntitle: A\n---\n\nText.\n";
    const after = "---\ntitle: B\n---\n\nText.\n";

    // When - comparing them
    const isTrivial = isTrivialRecordEdit({ after, before });

    // Then - the edit counts
    expect(isTrivial).toBe(false);
  });
});

describe("normalizeBody", () => {
  test("keeps fenced code on lines of its own, between prose", () => {
    // Given - prose around a fenced block
    const body = "Run it:\n\n```sh\n  okf check\n```\n\nThen *stop*.\n";

    // When - normalizing it
    const normalized = normalizeBody(body);

    // Then - the code keeps its lines and indentation
    expect(normalized).toBe("Run it:\n```sh\n  okf check\n```\nThen stop.");
  });

  test("reads an empty body as empty", () => {
    // Given - no body

    // When - normalizing it
    const normalized = normalizeBody("");

    // Then - nothing is left
    expect(normalized).toBe("");
  });
});
