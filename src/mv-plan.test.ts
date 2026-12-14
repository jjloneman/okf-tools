import { describe, expect, test } from "vitest";

import { MOVE_FROM } from "#test/records";

import { applyEdits } from "./migrate-edits.ts";
import { planMoveEdits, type PlanMoveParams } from "./mv-plan.ts";

/** Where it moves to, unless a test says otherwise. */
const TO = "docs/decisions/sub/a.md";

/** A record whose name is composed (NFC), as git prints it. */
const COMPOSED_FROM = "docs/decisions/café.md";

/** The same record's name decomposed (NFD), as some tools write a link. */
const DECOMPOSED = "café.md";

/** Where the composed record moves to. */
const COMPOSED_TO = "docs/decisions/sub/café.md";

/** The file whose links each test plans, unless it says otherwise. */
const REFERRER = "docs/decisions/b.md";

/** Plan a file's rewrites, with the defaults above for what isn't given. */
function plan(
  params: Partial<PlanMoveParams> & Pick<PlanMoveParams, "text">
): ReturnType<typeof planMoveEdits> {
  return planMoveEdits({
    bundleDir: "docs/decisions",
    filePath: REFERRER,
    from: MOVE_FROM,
    isRecordFile: () => false,
    shouldKeepRecordLine: false,
    to: TO,
    ...params,
  });
}

/** Plan a file's rewrites and apply them, failing on a refusal. */
function rewrite(
  params: Partial<PlanMoveParams> & Pick<PlanMoveParams, "text">
): string {
  const planned = plan(params);

  if (!planned.isOk) {
    throw new Error(planned.reason);
  }

  return applyEdits({ edits: planned.edits, text: params.text });
}

describe("planMoveEdits", () => {
  describe("a link to the moved record", () => {
    test.each([
      {
        description: "an inline link",
        expected: "See [A](sub/a.md).\n",
        text: "See [A](a.md).\n",
      },
      {
        description: "an image",
        expected: "![A](sub/a.md)\n",
        text: "![A](a.md)\n",
      },
      {
        description: "a link reference definition",
        expected: "See [A][a].\n\n[a]: sub/a.md\n",
        text: "See [A][a].\n\n[a]: a.md\n",
      },
      {
        description: "a #fragment, kept",
        expected: "See [A](sub/a.md#why).\n",
        text: "See [A](a.md#why).\n",
      },
      {
        description: "a ?query, kept",
        expected: "See [A](sub/a.md?plain=1).\n",
        text: "See [A](a.md?plain=1).\n",
      },
      {
        description: "a leading ./, kept",
        expected: "See [A](./sub/a.md).\n",
        text: "See [A](./a.md).\n",
      },
      {
        description: "a link from the bundle root, kept from there",
        expected: "See [A](/sub/a.md).\n",
        text: "See [A](/a.md).\n",
      },
      {
        description: "a percent-encoded link",
        expected: "See [A](sub/a.md).\n",
        text: "See [A](%61.md).\n",
      },
      {
        description: "two links on a line",
        expected: "[A](sub/a.md) and [again](sub/a.md#top)\n",
        text: "[A](a.md) and [again](a.md#top)\n",
      },
    ])("rewrites $description", ({ expected, text }) => {
      // When/Then - the link names the record at its new path
      expect(rewrite({ text })).toBe(expected);
    });

    test("drops a leading ./ that would climb out of the folder", () => {
      // Given - a referrer beside the record, which moves up a folder
      const text = "See [A](./a.md).\n";

      // When - planning the move
      const rewritten = rewrite({
        filePath: "docs/decisions/sub/b.md",
        from: "docs/decisions/sub/a.md",
        text,
        to: "docs/decisions/a.md",
      });

      // Then - the climb, with no ./ before it
      expect(rewritten).toBe("See [A](../a.md).\n");
    });

    test("keeps angle brackets, encoding the spaces in them", () => {
      // Given - a record whose name holds a space, linked in <…>
      const text = "See [A](<a b.md#top>).\n";

      // When - moving it into a folder whose name holds a space too
      const rewritten = rewrite({
        from: "docs/decisions/a b.md",
        text,
        to: "docs/decisions/new dir/a b.md",
      });

      // Then - still in <…>, each space percent-encoded (§6)
      expect(rewritten).toBe("See [A](<new%20dir/a%20b.md#top>).\n");
    });

    test.each([
      {
        description: "a space",
        expected: "See [A](new%20dir/a.md).\n",
        to: "docs/decisions/new dir/a.md",
      },
      {
        description: "brackets",
        expected: "See [A](x%5B1%5D/a.md).\n",
        to: "docs/decisions/x[1]/a.md",
      },
      {
        description: "an unbalanced parenthesis",
        expected: "See [A](x%28/a.md).\n",
        to: "docs/decisions/x(/a.md",
      },
    ])("percent-encodes a new path with $description", ({ expected, to }) => {
      // When/Then - each character a bare link can't hold, encoded
      expect(rewrite({ text: "See [A](a.md).\n", to })).toBe(expected);
    });

    test("leaves a link from the bundle root alone in a file in no bundle", () => {
      // Given - a README at the repo root, linking from a bundle root
      const text = "See [A](/a.md) and [B](docs/decisions/a.md).\n";

      // When - planning it with no bundle
      const rewritten = rewrite({
        bundleDir: undefined,
        filePath: "README.md",
        text,
      });

      // Then - only the relative link rewritten
      expect(rewritten).toBe(
        "See [A](/a.md) and [B](docs/decisions/sub/a.md).\n"
      );
    });
  });

  describe("a link left alone", () => {
    test.each([
      { description: "a URL", text: "[A](https://example.com/a.md)\n" },
      { description: "a mailto link", text: "[A](mailto:a@example.com)\n" },
      { description: "a bare fragment", text: "[A](#a.md)\n" },
      { description: "a bare query", text: "[A](?a.md)\n" },
      {
        description: "a protocol-relative URL",
        text: "[A](//example.com/a.md)\n",
      },
      { description: "a link to the repo root", text: "[A](../..)\n" },
      { description: "a link just above the repo", text: "[A](../../..)\n" },
      {
        description: "a link that climbs out of the repo",
        text: "[A](../../../a.md)\n",
      },
      { description: "a link in a code span", text: "Run `[A](a.md)`.\n" },
      {
        description: "a link in a fence",
        text: "```md\n[A](a.md)\n```\n",
      },
      { description: "a link to another record", text: "[C](c.md)\n" },
      {
        description: "a link to another record, not normalized",
        text: "[C](./sub/../c.md) [C](../decisions/c.md) [C](/x/../c.md)\n",
      },
    ])("leaves $description alone", ({ text }) => {
      // When - planning it
      const planned = plan({ text });

      // Then - no edits
      expect(planned).toStrictEqual({ edits: [], isOk: true });
    });

    test.each([
      { description: "the repo root", text: "[root](.)\n" },
      { description: "the folder above the repo", text: "[up](..)\n" },
    ])("leaves a link to $description alone from the root", ({ text }) => {
      // When - planning a README at the repo root
      const planned = plan({
        bundleDir: undefined,
        filePath: "README.md",
        text,
      });

      // Then - no edits
      expect(planned).toStrictEqual({ edits: [], isOk: true });
    });
  });

  describe("the moved record's own links", () => {
    test("recomputes each from its new folder", () => {
      // Given - the record, linking around its bundle and outside it
      const text = [
        "---",
        "type: Decision",
        "---",
        "",
        "[B](b.md) [C](./c.md) [D](other/d.md) [root](/b.md)",
        "[folder](other/) [own](sub/) [top](/) [web](https://example.com)",
        "[src](../../src/x.ts) [out](../../../x.md) [repo](../../)",
        "",
      ].join("\n");

      // When - moving it into sub/
      const rewritten = rewrite({ filePath: MOVE_FROM, text });

      // Then - each relative link climbs a folder, the rest as written
      expect(rewritten).toBe(
        [
          "---",
          "type: Decision",
          "---",
          "",
          "[B](../b.md) [C](../c.md) [D](../other/d.md) [root](/b.md)",
          "[folder](../other/) [own](./) [top](/) [web](https://example.com)",
          "[src](../../../src/x.ts) [out](../../../../x.md) [repo](../../../)",
          "",
        ].join("\n")
      );
    });

    test.each([
      {
        description: "kept when only its folder changes",
        expected: "[here](a.md#why)\n",
        to: TO,
      },
      {
        description: "renamed with it",
        expected: "[here](c.md#why)\n",
        to: "docs/decisions/sub/c.md",
      },
      {
        description: "kept as ./ when it names the folder it moves into",
        expected: "[here](./)\n",
        text: "[here](./sub/)\n",
        to: TO,
      },
    ])("writes a self-link $description", ({ expected, text, to }) => {
      // When/Then - the self-link names the record where it will be
      expect(
        rewrite({ filePath: MOVE_FROM, text: text ?? "[here](a.md#why)\n", to })
      ).toBe(expected);
    });

    test("leaves them as written when it stays in its folder", () => {
      // Given - the record, linking other files by paths not normalized
      const text =
        "[C](../decisions/c.md) [D](./sub/../d.md) [root](/x/../b.md)\n";

      // When - renaming it in its folder
      const planned = plan({
        filePath: MOVE_FROM,
        text,
        to: "docs/decisions/c2.md",
      });

      // Then - no edits, since each still names the same file
      expect(planned).toStrictEqual({ edits: [], isOk: true });
    });

    test("rewrites its sources from its new folder", () => {
      // Given - the record, citing a source file by a relative path
      const text = [
        "---",
        "type: Decision",
        "sources:",
        "  - id: code",
        "    resource: ../../src/x.ts",
        "---",
        "",
      ].join("\n");

      // When - moving it into sub/
      const rewritten = rewrite({ filePath: MOVE_FROM, text });

      // Then - the source climbs one more folder
      expect(rewritten).toBe(text.replace("../../src", "../../../src"));
    });
  });

  describe("a path field", () => {
    test.each([
      {
        description: "a plain superseded_by",
        expected: "superseded_by: sub/a.md",
        field: "superseded_by: a.md",
      },
      {
        description: "a superseded_by from the bundle root",
        expected: "superseded_by: /sub/a.md",
        field: "superseded_by: /a.md",
      },
      {
        description: "a single-quoted resource",
        expected: "resource: 'sub/a.md'",
        field: "resource: 'a.md'",
      },
      {
        description: "a double-quoted computation",
        expected: 'computation: "sub/a.md"',
        field: 'computation: "a.md"',
      },
      {
        description: "a plain path that needs quoting once rewritten",
        expected: `superseded_by: "it's/a.md"`,
        field: "superseded_by: a.md",
        to: "docs/decisions/it's/a.md",
      },
      {
        description: "a path percent-encoded once rewritten",
        expected: "superseded_by: new%20dir/a.md",
        field: "superseded_by: a.md",
        to: "docs/decisions/new dir/a.md",
      },
    ])("rewrites $description in its style", ({ expected, field, to = TO }) => {
      // Given - a record whose field names the moved record
      const text = `---\ntype: Decision\n${field}\n---\n`;

      // When/Then - the field rewritten, in the style it was written in
      expect(rewrite({ text, to })).toBe(
        `---\ntype: Decision\n${expected}\n---\n`
      );
    });

    test("rewrites a resource in a sources list, by position", () => {
      // Given - two sources, one citing the moved record
      const text = [
        "---",
        "type: Decision",
        "sources:",
        "  - id: other",
        "    resource: c.md",
        "  - { id: moved, resource: a.md }",
        "---",
        "",
      ].join("\n");

      // When/Then - only the moved record's resource rewritten
      expect(rewrite({ text })).toBe(
        text.replace("resource: a.md", "resource: sub/a.md")
      );
    });

    test("rewrites a superseded_by with a raw space, encoding it", () => {
      // Given - a superseded_by naming the record with a raw space
      const text = "---\ntype: Decision\nsuperseded_by: a b.md\n---\n";

      // When - moving it into sub/
      const rewritten = rewrite({
        from: "docs/decisions/a b.md",
        text,
        to: "docs/decisions/sub/a b.md",
      });

      // Then - only a source's resource is a scope descriptor (§6.2)
      expect(rewritten).toBe(
        "---\ntype: Decision\nsuperseded_by: sub/a%20b.md\n---\n"
      );
    });

    test("leaves a path field with a scope descriptor alone", () => {
      // Given - a resource naming the record, then what part of it
      const text =
        "---\ntype: Decision\nsources:\n  resource: a.md lines 1-5\n---\n";

      // When/Then - no edits
      expect(plan({ text })).toStrictEqual({ edits: [], isOk: true });
    });

    test.each([
      { description: "a literal", indicator: "|-" },
      { description: "a folded", indicator: ">-" },
      { description: "a clipped literal", indicator: "|" },
      { description: "a clipped folded", indicator: ">" },
    ])("refuses $description block scalar", ({ indicator }) => {
      // Given - a superseded_by naming the record in a block scalar
      const text = `---\ntype: Decision\nsuperseded_by: ${indicator}\n  a.md\n---\n`;

      // When/Then - refused, saying what to write by hand
      expect(plan({ text })).toStrictEqual({
        isOk: false,
        reason:
          'docs/decisions/b.md: superseded_by is a block scalar, which okf mv doesn\'t rewrite; change it to "sub/a.md" by hand, or move the record by hand',
      });
    });

    test("refuses frontmatter with an anchor", () => {
      // Given - a field naming the record, beside an anchor
      const text =
        "---\ntype: Decision\nsuperseded_by: a.md\nx-base: &base value\nx-copy: *base\n---\n";

      // When/Then - refused, naming okf mv
      expect(plan({ text })).toStrictEqual({
        isOk: false,
        reason:
          "docs/decisions/b.md: uses YAML anchors or aliases, which okf mv doesn't edit, since a change would reach every alias; edit it by hand",
      });
    });

    test("takes an anchor in frontmatter whose fields stay as they are", () => {
      // Given - an anchor, a field naming another record, and a body link
      const text =
        "---\ntype: Decision\nsuperseded_by: c.md\nx-base: &base value\n---\n\n[A](a.md)\n";

      // When/Then - only the body link rewritten
      expect(rewrite({ text })).toBe(text.replace("(a.md)", "(sub/a.md)"));
    });
  });

  describe("an index that will no longer list the record", () => {
    test("leaves its list line, and rewrites its prose links", () => {
      // Given - an index listing the record, and linking it in prose
      const text = [
        "# Decisions",
        "",
        "- [A](a.md) - The first.",
        "- [C](c.md) - The third.",
        "",
        "Start with [A](a.md).",
        "",
      ].join("\n");

      // When - planning it, keeping its record line
      const rewritten = rewrite({
        filePath: "docs/decisions/index.md",
        shouldKeepRecordLine: true,
        text,
      });

      // Then - the list line as it was, the prose link rewritten
      expect(rewritten).toBe(
        text.replace("Start with [A](a.md)", "Start with [A](sub/a.md)")
      );
    });

    test("rewrites a list line's link when told not to keep it", () => {
      // When/Then - the list line rewritten like any link
      expect(
        rewrite({
          filePath: "docs/decisions/index.md",
          text: "- [A](a.md) - The first.\n",
        })
      ).toBe("- [A](sub/a.md) - The first.\n");
    });
  });

  test("gives each edit the line it's on", () => {
    // Given - a field and two body links, on known lines
    const text = [
      "---",
      "type: Decision",
      "superseded_by: a.md",
      "---",
      "",
      "See [A](a.md).",
      "",
      "[a]: a.md",
      "",
    ].join("\n");

    // When - planning it
    const planned = plan({ text });

    // Then - lines 3, 6, and 8
    expect(planned.isOk && planned.edits.map(({ line }) => line)).toStrictEqual(
      [3, 6, 8]
    );
  });

  describe("a path in another Unicode form", () => {
    test.each([
      {
        description: "a body link, where the disk finds it as the record",
        expected: "See [C](sub/café.md).\n",
        filePath: REFERRER,
        isFound: true,
        text: `See [C](${DECOMPOSED}).\n`,
      },
      {
        description: "a body link, where the disk finds another file or none",
        expected: `See [C](${DECOMPOSED}).\n`,
        filePath: REFERRER,
        isFound: false,
        text: `See [C](${DECOMPOSED}).\n`,
      },
      {
        description: "a path field",
        expected: '---\nsuperseded_by: "sub/café.md"\n---\n',
        filePath: REFERRER,
        isFound: true,
        text: `---\nsuperseded_by: ${DECOMPOSED}\n---\n`,
      },
      {
        description: "the record's own link, relative",
        expected: "See [me](café.md).\n",
        filePath: COMPOSED_FROM,
        isFound: true,
        text: `See [me](${DECOMPOSED}).\n`,
      },
      {
        description: "the record's own link, from the bundle root",
        expected: "See [me](/sub/café.md).\n",
        filePath: COMPOSED_FROM,
        isFound: true,
        text: `See [me](/${DECOMPOSED}).\n`,
      },
    ])(
      "rewrites $description: $isFound",
      ({ expected, filePath, isFound, text }) => {
        // Given - a disk that finds the decomposed spelling as the record,
        // as macOS does, or doesn't, as Linux doesn't
        const isRecordFile = (linked: string): boolean =>
          isFound && linked === `docs/decisions/${DECOMPOSED}`;

        // When/Then - it names the new path only where the disk finds it
        expect(
          rewrite({
            filePath,
            from: COMPOSED_FROM,
            isRecordFile,
            text,
            to: COMPOSED_TO,
          })
        ).toBe(expected);
      }
    );

    test("refuses a block scalar naming the record decomposed", () => {
      // Given - superseded_by in a block scalar, spelled decomposed
      const text = `---\nsuperseded_by: >-\n  ${DECOMPOSED}\n---\n`;

      // When - planning it, on a disk that finds it as the record
      const planned = plan({
        from: COMPOSED_FROM,
        isRecordFile: () => true,
        text,
        to: COMPOSED_TO,
      });

      // Then - it refuses, as for the record's own spelling
      expect(planned).toStrictEqual({
        isOk: false,
        reason:
          'docs/decisions/b.md: superseded_by is a block scalar, which okf mv doesn\'t rewrite; change it to "sub/café.md" by hand, or move the record by hand',
      });
    });

    test("leaves an old index's list line, and rewrites its prose", () => {
      // Given - an index listing the record decomposed, and linking it so
      const text = `- [C](${DECOMPOSED}) - The record.\n\nSee [C](${DECOMPOSED}).\n`;

      // When - planning it, keeping its record line
      const rewritten = rewrite({
        filePath: "docs/decisions/index.md",
        from: COMPOSED_FROM,
        isRecordFile: () => true,
        shouldKeepRecordLine: true,
        text,
        to: COMPOSED_TO,
      });

      // Then - the list line as it was, for the sync to drop
      expect(rewritten).toBe(
        `- [C](${DECOMPOSED}) - The record.\n\nSee [C](sub/café.md).\n`
      );
    });
  });
});
