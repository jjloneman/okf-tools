import { describe, expect, test } from "vitest";

import { maskCode } from "./markdown-code.ts";
import { listTargets } from "./migrate-paths.ts";
import { readLinkTargets } from "./spec-readers.ts";

describe("planMoveEdits finds every link okf check reads", () => {
  /** Link forms on one line, each with a link `okf check` reads. */
  const CORPUS = [
    "[a](x.md)",
    "[a](<x.md>)",
    '[a](x.md "A title")',
    "[a](  x.md  )",
    "[a]( <x.md> )",
    "[a](x.md#part)",
    "[a](x.md?q=1)",
    "[a](../x.md)",
    "[a](/x.md)",
    "[a](./x.md)",
    "[a](sub/)",
    "[a](<x two.md>)",
    "[a](x(1).md)",
    "[a](x.md 'A title')",
    "[a](x.md (A title))",
    "[a](https://example.com/x)",
    "[a](#part)",
    "[](x.md)",
    "[a `code`](x.md)",
    "text [a](x.md) and [b](y.md) and ![i](i.png)",
    "* [a](x.md) - item",
  ];

  test.each(CORPUS.map((line) => ({ description: line, line })))(
    "$description",
    ({ line }) => {
      // When - reading the line as okf check does, and as okf mv does
      const read = readLinkTargets(line);
      const found = listTargets({ body: line, masked: maskCode(line) }).map(
        ({ target }) => target.replace(/^<(?<inner>.*)>$/u, "$<inner>")
      );

      // Then - okf check read a link, and okf mv found each one it read
      expect(read.length).toBeGreaterThan(0);
      expect(found).toStrictEqual(expect.arrayContaining(read));
    }
  );

  /*
   * The forms okf check reads a target in that okf mv doesn't find as it is.
   *
   * - `[a\]` is link text that never closes, so `(x.md)` is no link, and
   *   okf mv rightly skips it.
   */
  test.each([
    {
      description: "link text ending in an escaped bracket",
      found: [],
      line: String.raw`[a\](x.md)`,
      read: ["x.md"],
    },
  ])("differs only on $description", ({ found, line, read }) => {
    // When/Then - what each reads there
    expect(readLinkTargets(line)).toStrictEqual(read);

    expect(
      listTargets({ body: line, masked: maskCode(line) }).map(
        ({ target }) => target
      )
    ).toStrictEqual(found);
  });
});
