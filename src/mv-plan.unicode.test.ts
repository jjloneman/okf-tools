import { describe, expect, test } from "vitest";

import { plan, REFERRER, rewrite } from "#test/mv-plan";

/** A record whose name is composed (NFC), as git prints it. */
const COMPOSED_FROM = "docs/decisions/café.md";

/** The same record's name decomposed (NFD), as some tools write a link. */
const DECOMPOSED = "café.md";

/** Where the composed record moves to. */
const COMPOSED_TO = "docs/decisions/sub/café.md";

describe("planMoveEdits", () => {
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
