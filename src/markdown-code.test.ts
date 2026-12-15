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
    "See [a](a.md).\n",
    "Text\n\n    [b](b.md)\n",
    "Text\n[c]: c.md\n\n[d]: d.md\n",
    "- a\n\n    ```\n    [e](e.md)\n    ```\n\n  [f](f.md)\n",
    "> ```\n> [g](g.md)\n> ```\n> [h](h.md)\n",
    ">     [i](i.md)\n",
    "- a\n\n      [j](j.md)\n\n  [k](k.md)\n",
    "Text\n    [l](l.md)\n",
    "`[m](m.md)` and [n](n.md)\n",
    "<!--\n```\n-->\n[o](o.md)\n",
    "[p]:\n  p.md\n",
    "- a\n  ```\n  [q](q.md)\n```\n[r](r.md)\n```\n",
    "-\n\n      [s](s.md)\n",
  ];

  test.each(
    CORPUS.map((body) => ({ body, description: JSON.stringify(body) }))
  )("read the same targets in $description", ({ body }) => {
    // When - reading the body as okf check does, and as okf mv does
    const reported = readW115Targets(body);
    const found = listTargets({ body, masked: maskCode(body) }).map(
      ({ target }) => target.replace(/^<(?<inner>.*)>$/u, "$<inner>")
    );

    // Then - the same targets, in any order
    const byText = (a: string, b: string): number => a.localeCompare(b);

    expect(found.sort(byText)).toStrictEqual(reported.sort(byText));
  });
});
