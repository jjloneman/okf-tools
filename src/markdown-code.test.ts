import { describe, expect, test } from "vitest";

import { concept } from "#test/records";

import { readCheckedFile } from "./check-file.ts";
import {
  listFencedLines,
  listFenceStarts,
  maskCode,
  maskFences,
} from "./markdown-code.ts";
import { listTargets } from "./migrate-paths.ts";
import { checkLinks } from "./spec-checks.ts";

/** What `W115` reports a missing link's target in. */
const W115_TARGET = /^link target "(?<target>.*)" is not in the bundle/u;

/** Read each target `W115` would report in a body, every path missing. */
function readW115Targets(body: string): string[] {
  const file = readCheckedFile({
    bundleDir: "kb",
    doesExist: () => false,
    filePath: "kb/a.md",
    text: `${concept([])}\n${body}`,
  });

  return checkLinks(file).map(
    ({ message }) => W115_TARGET.exec(message)?.groups?.target ?? message
  );
}

describe("maskCode", () => {
  test.each([
    {
      body: "See `a.md` and [B](b.md).\n",
      description: "an inline code span",
      expected: "See        and [B](b.md).\n",
    },
    {
      body: "``a ` b`` then `c`\n",
      description: "spans of different lengths, one holding a backtick",
      expected: "          then    \n",
    },
    {
      body: "a ``b` c\n",
      description: "a run with no closing run, as plain text",
      expected: "a ``b` c\n",
    },
    {
      body: "`a\nb`\n",
      description: "a span that would close on the next line",
      expected: "`a\nb`\n",
    },
    {
      body: "```\n[A](a.md)\n```\n[B](b.md)\r\n",
      description: "fenced code, with every offset kept",
      expected: "   \n         \n   \n[B](b.md)\r\n",
    },
    {
      body: "Text\n\n    [A](a.md)\n",
      description: "indented code (§4.4)",
      expected: "Text\n\n             \n",
    },
    {
      body: "> ```\n> [A](a.md)\n> ```\n>     [B](b.md)\n",
      description: "quoted code, fenced and indented, from past the `>`",
      expected: ">    \n>          \n>    \n>              \n",
    },
    {
      body: "- a\n\n    ```\n    [A](a.md)\n    ```\n",
      description: "a fence four columns into a list item",
      expected: "- a\n\n       \n             \n       \n",
    },
    {
      body: "- a\n\n      x\n\n      y\n",
      description: "a blank line inside an item's indented code",
      expected: "- a\n\n       \n\n       \n",
    },
    {
      body: "<pre>\n\n[A](a.md)\n</pre>\n[B](b.md)\n",
      description: "raw HTML text, past a blank line",
      expected: "     \n\n         \n      \n[B](b.md)\n",
    },
    { body: "", description: "an empty body", expected: "" },
  ])("blanks out $description", ({ body, expected }) => {
    // Given/When - masking the code
    const masked = maskCode(body);

    // Then - the code blanked, at the same length
    expect(masked).toBe(expected);
    expect(masked).toHaveLength(body.length);
  });
});

describe("listFenceStarts", () => {
  test.each([
    {
      body: "a\n```sql\nx\n```\n```\ny\n```\n",
      description: "two fences, one right after the other",
      expected: [1, 4],
    },
    {
      body: "~~~~\n```\nx\n~~~~\n",
      description: "a fence that holds another fence's mark",
      expected: [0],
    },
    {
      body: "```\nnever closed\n",
      description: "a fence that never closes",
      expected: [0],
    },
    {
      body: "- a\n\n    ```\n    x\n    ```\n> ~~~\n",
      description: "a fence in a list item and one in a quote",
      expected: [2, 5],
    },
    {
      body: "- a\n  ```\n  x\n```\n",
      description: "a fence its item's end closes, and the next one opens",
      expected: [1, 3],
    },
    {
      body: "no code\n",
      description: "no fence",
      expected: [],
    },
  ])("lists $description", ({ body, expected }) => {
    // Given/When/Then - the 0-based line each fence opens on
    expect(listFenceStarts(body)).toStrictEqual(expected);
  });
});

describe("listFencedLines", () => {
  test("says which lines are fenced, not those of indented code", () => {
    // Given - a fence, then indented code
    const body = "```\nx\n```\n\n    y\n";

    // When/Then - the fence's lines alone
    expect(listFencedLines(body)).toStrictEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("maskFences", () => {
  test.each([
    {
      body: "~~~~\n```\nx\n~~~~\nafter\n",
      description: "a fence closed only by its own mark",
      expected: "    \n   \n \n    \nafter\n",
    },
    {
      body: "```\nx\n``\ny\n",
      description: "a fence a shorter mark doesn't close",
      expected: "   \n \n  \n \n",
    },
    {
      body: "`a` b\n\n    `c`\n",
      description: "nothing outside a fence, indented code included",
      expected: "`a` b\n\n    `c`\n",
    },
    {
      body: "---\ntags:\n  - ```\nx: 1\n---\n",
      description: "a frontmatter list's fence, which its next key closes",
      expected: "---\ntags:\n  -    \nx: 1\n---\n",
    },
  ])("masks $description", ({ body, expected }) => {
    // Given/When/Then - only the fenced lines blanked
    expect(maskFences(body)).toBe(expected);
  });
});

describe("W115 and listTargets", () => {
  /*
   * Bodies holding links beside code, so the links `okf check` reports and
   * those `okf mv` and `okf migrate` rewrite are the same ones.
   *
   * - Every path is relative and plain, and no link is an image's, which
   *   `W115` doesn't read.
   */
  const CORPUS = [
    { body: "See [a](a.md).\n", expected: ["a.md"] },
    { body: "Text\n\n    [b](b.md)\n", expected: [] },
    { body: "Text\n[c]: c.md\n\n[d]: d.md\n", expected: ["d.md"] },
    {
      body: "- a\n\n    ```\n    [e](e.md)\n    ```\n\n  [f](f.md)\n",
      expected: ["f.md"],
    },
    { body: "> ```\n> [g](g.md)\n> ```\n> [h](h.md)\n", expected: ["h.md"] },
    { body: ">     [i](i.md)\n", expected: [] },
    { body: "- a\n\n      [j](j.md)\n\n  [k](k.md)\n", expected: ["k.md"] },
    { body: "Text\n    [l](l.md)\n", expected: ["l.md"] },
    { body: "`[m](m.md)` and [n](n.md)\n", expected: ["n.md"] },
    { body: "<!--\n```\n-->\n[o](o.md)\n", expected: ["o.md"] },
    { body: "[p]:\n  p.md\n", expected: ["p.md"] },
    {
      body: "- a\n  ```\n  [q](q.md)\n```\n[r](r.md)\n```\n",
      expected: [],
    },
    { body: "-\n\n      [s](s.md)\n", expected: [] },
    { body: "[a]:\n<b c.md>\n'T'\n", expected: ["b c.md"] },
    { body: "[a]:\n  b.md\n  'T'\n[c]: d.md\n", expected: ["b.md", "d.md"] },
    { body: "[a]:\n\nb.md\n", expected: [] },
    { body: "[a]: `x.md`\nnext.md\n", expected: [] },
    { body: "[a]: `x`y.md\n", expected: [] },
    { body: "[a]:\n`x` y.md\n", expected: [] },
    { body: "[a]: b.md`x`\n", expected: [] },
    { body: "[a]:\nb.md`x`\n", expected: [] },
    { body: "[a]: <b `x` c.md>\n", expected: [] },
    { body: "[a]: b.md\n    [c](d.md)\n", expected: ["b.md", "d.md"] },
    { body: "[a]: b.md\n<span>\n[c]: d.md\n", expected: ["b.md"] },
    {
      body: "[a]: b.md\n[^1]: Note\n\n    See [c](d.md).\n",
      expected: ["b.md", "d.md"],
    },
    { body: "> | a |\n> | - |\n[a]: b.md\n", expected: ["b.md"] },
    { body: "[a]:\n[b]: c.md\n", expected: [] },
    { body: "[a]:\n> b.md\n", expected: [] },
    { body: "- x\n\n  [a]:\nb.md\n", expected: ["b.md"] },
    { body: "Text\n[a]:\nb.md\n", expected: [] },
    { body: "Text\n<div>\n> ```\n> [x](x.md)\n> ```\n", expected: ["x.md"] },
    { body: "> <div>\n[a]: b.md\n", expected: ["b.md"] },
    { body: "> <div>\n    [x](x.md)\n", expected: [] },
    { body: "> <!--\n[a]: b.md\n", expected: ["b.md"] },
    { body: "- <div>\n[a]: b.md\n", expected: ["b.md"] },
    { body: "[a]:\nb.md\n\nSee [c](c.md).\n", expected: ["b.md", "c.md"] },
    { body: "<pre>\n\n[a]: b.md\n</pre>\n[c]: d.md\n", expected: ["d.md"] },
    { body: "<pre>\n[x](x.md)\n</pre>\n[y](y.md)\n", expected: ["y.md"] },
    { body: "<script>\n\n[x](x.md)\n</script>\n", expected: [] },
    { body: "<?a\n\n[x](x.md)\n?>\n[y](y.md)\n", expected: ["y.md"] },
    { body: "<!X\n\n[x](x.md)\n>\n[y](y.md)\n", expected: ["y.md"] },
    {
      body: "Text\n<![CDATA[\n\n[x](x.md)\n]]>\n[y](y.md)\n",
      expected: ["y.md"],
    },
    { body: "<div>\n```\n[x](x.md)\n```\n[y](y.md)\n", expected: ["y.md"] },
    { body: "[a]: b.md\n| - |\n\n[c]: d.md\n", expected: ["d.md"] },
    { body: "[a]: b.md\n[c]: d.md\n| - |\n", expected: [] },
    { body: "[a]: b.md\n'T'\n| - |\n", expected: [] },
    { body: "[a]:\n|-|\n", expected: [] },
    { body: "[a]: b.md\nText\n| - |\n", expected: [] },
    { body: "[a]: b.md\nx | y\n| - |\n| - |\n", expected: ["b.md"] },
    { body: "[a]: b.md\n| - | - |\nx\n| - |\n", expected: ["b.md"] },
    { body: "x | y\n| - |\n\n[a]: b.md\n| - |\n", expected: [] },
    { body: "Text\n[^1]: note\n\n    [x](x.md)\n", expected: ["x.md"] },
    {
      body: "| a |\n| - |\n[^1]: note\n\n    [x](x.md)\n",
      expected: ["x.md"],
    },
  ];

  test.each(
    CORPUS.flatMap(({ body, expected }) => [
      { body, description: JSON.stringify(body), expected },
      {
        body: body.replaceAll("\n", "\r\n"),
        description: `${JSON.stringify(body)} with CRLF`,
        expected,
      },
    ])
  )("read the same targets in $description", ({ body, expected }) => {
    // When - reading the body as okf check does, and as okf mv does
    const reported = readW115Targets(body);
    const found = listTargets({ body, masked: maskCode(body) }).map(
      ({ target }) => target.replace(/^<(?<inner>.*)>$/u, "$<inner>")
    );

    // Then - the targets CommonMark reads, in both, in any order
    const byText = (a: string, b: string): number => a.localeCompare(b);

    expect(reported.sort(byText)).toStrictEqual(expected);
    expect(found.sort(byText)).toStrictEqual(expected);
  });
});
