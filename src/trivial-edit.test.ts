import { describe, expect, test } from "vitest";

import { maskCode } from "./markdown-code.ts";
import { listTargets } from "./migrate-paths.ts";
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
      after: "* ```\n  x\n  ```\n",
      before: "- ```\n  x\n  ```\n",
      description: "the bullet of an item that opens with a fence",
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
    {
      after: "- a\n\n      code\n",
      before: "-   a\n\n        code\n",
      description: "indented code in a list item re-indented with it",
    },
    {
      after: "- a\n\n      code\n",
      before: "- a\n\n\t  code\n",
      description: "a tab across a list item's indentation made spaces",
    },
    {
      after: "- a\n  - b more b\n",
      before: "- a\n  - b\n    more b\n",
      description: "a nested item's continuation line re-wrapped",
    },
    {
      after: "Text more\n",
      before: "Text\n    more\n",
      description: "an indented line inside a paragraph re-wrapped",
    },
    {
      after: "`x`\nfoo\n",
      before: "`x`\n    foo\n",
      description: "an indented line after a line of inline code",
    },
    {
      after: "- a\n\n  ```\n  x\n  ```\n\n    see [l](sub/a.md)\n",
      before: "- a\n\n  ```\n  x\n  ```\n\n    see [l](a.md)\n",
      description: "a link repaired in a list item after fenced code",
    },
    {
      after: "<!-- c -->\n[a]: sub/a.md\n",
      before: "<!-- c -->\n[a]: a.md\n",
      description: "a definition after an HTML comment repaired",
    },
    {
      after: '[a]: a.md\n  "T"\n[b]: sub/b.md\n',
      before: '[a]: a.md\n  "T"\n[b]: b.md\n',
      description: "a definition after one titled on its next line",
    },
    {
      after: "Some text\n\n[a]: y.md\n",
      before: "Some text\n\n[a]: x.md\n",
      description: "a definition after a blank line repaired",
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
      after: "2. ```\n   x\n   ```\n",
      before: "1. ```\n   x\n   ```\n",
      description: "the number of an item that opens with a fence",
    },
    {
      after: "2.     code\n",
      before: "1.     code\n",
      description: "the number of an item that opens with indented code",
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
      after: "<pre>\n\na  b\n</pre>\n",
      before: "<pre>\n\na b\n</pre>\n",
      description: "a space in raw HTML text, which shows as written",
    },
    {
      after: "<pre>\n\n  see [x](b.md)\n</pre>\n",
      before: "<pre>\n\n  see [x](a.md)\n</pre>\n",
      description: "a link's target in raw HTML text",
    },
    {
      after: "[a]: y.md\n| - |\n",
      before: "[a]: x.md\n| - |\n",
      description: "a table's heading that only looks like a definition",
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
    {
      after: "Text\n\n    if a:\n    y()\n",
      before: "Text\n\n    if a:\n        y()\n",
      description: "indentation in indented code",
    },
    {
      after: "    a\n",
      before: "    *a*\n",
      description: "markup in indented code",
    },
    {
      after: "    [a](sub/a.md)\n",
      before: "    [a](a.md)\n",
      description: "a link-shaped text in indented code",
    },
    {
      after: "    a\n    b\n",
      before: "    a\n\n    b\n",
      description: "a blank line inside indented code",
    },
    {
      after: "- a\n\n      x\n      y\n",
      before: "- a\n\n      x\n        y\n",
      description: "indentation in a list item's indented code",
    },
    {
      after: "Make:\n\n    all:\n        cc x.c\n",
      before: "Make:\n\n    all:\n    \tcc x.c\n",
      description: "a tab turned into spaces inside indented code",
    },
    {
      after: "-     code\n      more  x\n",
      before: "-     code\n      more\n x\n",
      description: "code in a list item that opens with it",
    },
    {
      after: "[^1]: A note.\n[a]: y.md\n",
      before: "[^1]: A note.\n[a]: x.md\n",
      description: "a definition-shaped line after a footnote",
    },
  ])("says no for $description", ({ after, before }) => {
    // Given - two bodies with a meaningful difference

    // When - comparing them
    const isTrivial = isTrivialEdit({ after, before });

    // Then - the edit counts
    expect(isTrivial).toBe(false);
  });

  test.each([
    {
      after: '---\ntitle: "A"\ngenerated: { by: "a/1" }\n---\n\nText.\n',
      before: "---\ntitle: A\ngenerated: { by: a/1 }\n---\n\nText.\n",
      description: "yes for values quoted where they weren't",
      isTrivial: true,
    },
    {
      after: '---\ntitle: "1.0"\n---\n\nText.\n',
      before: "---\ntitle: 1.0\n---\n\nText.\n",
      description: "no for a number quoted into text",
      isTrivial: false,
    },
    {
      after: "Text.\n",
      before: "---\ntitle: A\n---\nText.\n",
      description: "no for frontmatter taken out",
      isTrivial: false,
    },
    {
      after: "---\ntitle: A\n---\nText.\n",
      before: "Text.\n",
      description: "no for frontmatter added",
      isTrivial: false,
    },
  ])("says $description", ({ after, before, isTrivial }) => {
    // When/Then - whether the frontmatter means the same
    expect(isTrivialRecordEdit({ after, before })).toBe(isTrivial);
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

  test("keeps indented code past its list item's content", () => {
    // Given - a list item holding indented code
    const body = "- Run:\n\n      okf check\n\nDone.\n";

    // When - normalizing it
    const normalized = normalizeBody(body);

    // Then - the code keeps the columns past the item's content
    expect(normalized).toBe("- Run:\n    okf check\nDone.");
  });

  test("reads an empty body as empty", () => {
    // Given - no body

    // When - normalizing it
    const normalized = normalizeBody("");

    // Then - nothing is left
    expect(normalized).toBe("");
  });
});

describe("isTrivialEdit, after every rewrite listTargets finds", () => {
  /*
   * Bodies that hold link targets beside text that only looks like one, so
   * each target `okf mv` and `okf migrate` rewrite must read as a repair.
   *
   * - Each is tried with LF and CRLF line endings.
   */
  const CORPUS = [
    "See [a](a.md) and ![c](c.png).\n",
    "See [a][a].\n\n[a]: a.md\n[b]: <b c.md> 'B'\n",
    "Some text\n[a]: a.md\n\n[b]: b.md\n",
    "- a\n\n      [x](x.md)\n\n  [y](y.md)\n",
    "<!-- c -->\n[a]: a.md\n",
    '[a]: a.md\n  "T"\n[b]: b.md\n',
    "# H\n[a]: a.md\n---\n[b]: b.md\n",
    "- a\n\n  ```\n  [x](x.md)\n  ```\n\n    see [l](a.md)\n",
    "[^1]: A note.\n[a]: a.md\n\n[b]: b.md\n",
    "> quote\n[a]: a.md\n>\n[b]: b.md\n",
    "-\tfoo\n\n    bar [b](b.md)\n",
    "Text\n    # Not a heading\n[a]: a.md\n\n[b]: b.md\n",
    "- [a]: a.md\n  [b]: b.md\n",
    '[a]: a.md "T \\"q\\""\n[b]: b.md\n',
    "1. First\n   - sub\n2. Second\n\n       [x](x.md)\n\n   [y](y.md)\n",
    "- a\n\n    ```\n    [x](x.md)\n    ```\n\n  [y](y.md)\n",
    "> ```\n> [x](x.md)\n> ```\n> [y](y.md)\n",
    ">     [x](x.md)\n\n> [y](y.md)\n",
    "- a\n  ```\n  [x](x.md)\n```\n[z](z.md)\n```\n[y](y.md)\n",
    "[a]: `x`\nnext [y](y.md)\n",
    "<!--\n```\n-->\n[a]: a.md\n```\n[b](b.md)\n```\n",
    "-\n\n      [x](x.md)\n\n[y](y.md)\n",
    "[a]:\n  a.md\n  'T'\n[b]:\n<b c.md>\n",
    "- x\n\n  [a]:\na.md\n",
    "Text\n<div>\n> ```\n> [x](x.md)\n> ```\n",
    "> <div>\n[a]: a.md\n",
    "> <!--\n[a]: a.md\n",
    "- <div>\n[a]: a.md\n",
  ];

  test.each(
    CORPUS.flatMap((body) => [
      { body, description: JSON.stringify(body) },
      {
        body: body.replaceAll("\n", "\r\n"),
        description: `${JSON.stringify(body)} with CRLF`,
      },
    ])
  )("reads $description as trivial", ({ body }) => {
    // Given - every target rewritten, longer and angled, back to front
    const targets = listTargets({ body, masked: maskCode(body) });
    let after = body;

    for (const { start, target } of targets.sort((a, b) => b.start - a.start)) {
      const inner = target.replace(/^<(?<path>.*)>$/u, "$<path>");
      const end = start + target.length;

      after = `${after.slice(0, start)}<moved/${inner}>${after.slice(end)}`;
    }

    // When - comparing the two
    const isTrivial = isTrivialEdit({ after, before: body });

    // Then - the rewrites read as link repair
    expect(after).not.toBe(body);
    expect(isTrivial).toBe(true);
  });
});
