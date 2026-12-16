/*
 * `T006` beside what must agree with it: the edits the agent rules say need no
 * re-stamp, the edits the merge driver keeps a sign-off through, and the keys
 * `T001` names once a record is a draft.
 */

import { describe, expect, test } from "vitest";

import { concept } from "#test/repo";

import type { ContentMoves } from "./content-keys.ts";

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { RESTAMP_EXCEPTION_LIST } from "./restamp-exceptions.ts";
import { isTrivialRecordEdit } from "./trivial-edit.ts";
import { buildTrustRules } from "./trust-rules.ts";

/** A commit's full hash, for a permalink. */
const OLD_SHA = "1".repeat(40);

/** The lines that make a record signed off. */
const SIGNED: readonly string[] = [
  "status: stable",
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
  "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]",
];

/** `SIGNED` after a re-stamp, so the sign-off no longer counts. */
const RESTAMPED: readonly string[] = [
  "status: draft",
  "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
  "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]",
];

/** The frontmatter every edit below starts from, as `key: value` lines. */
const HELD: readonly string[] = [
  "title: A",
  "description: About A.",
  "tags: [a]",
  "stale_after: 2027-01-01",
  "sources:",
  "  - { id: old, resource: ../src/old.ts, title: src/old.ts }",
  "  - { id: split, resource: ../src/whole.ts, title: src/whole.ts }",
  `  - { id: url, resource: "https://github.com/o/r/blob/${OLD_SHA}/a.md" }`,
];

/** `src/old.ts` was renamed, and `src/part.ts` split out of `whole.ts`. */
const MOVES: ContentMoves = {
  heldPaths: new Set(),
  isBaseRootRelative: false,
  isIncomplete: false,
  isRootRelative: false,
  listRenames: (filePath) => (filePath === "src/new.ts" ? ["src/old.ts"] : []),
  listSplits: (filePath) =>
    filePath === "src/part.ts" ? ["src/whole.ts"] : [],
};

/** Each listed exception, by its name there, as an edit to `HELD`. */
const EDITS: Readonly<Record<string, (text: string) => string>> = {
  "`stale_after`": (text) => text.replace("2027-01-01", "2027-06-01"),
  "`tags`": (text) => text.replace("tags: [a]", "tags: [a, b]"),
  "a `sources` entry": (text) =>
    text.replace(
      "  - { id: url",
      "  - { id: part, resource: ../src/part.ts, title: src/part.ts }\n  - { id: url"
    ),
  "a `sources` path": (text) => text.replaceAll("src/old.ts", "src/new.ts"),
  "a GitHub permalink": (text) => text.replace(OLD_SHA, "2".repeat(40)),
  "a trivial edit": (text) => text.replace("title: A\n", 'title: "A"\n'),
  "the order of `sources`": (text) =>
    swapLines({ first: "  - { id: old", text }),
  "the order of top-level keys": (text) => swapLines({ first: "title", text }),
};

/** List one trust rule's messages for an edited `kb/a.md`. */
function findMessages(params: {
  /** The record on the base. @example `concept([...HELD, ...SIGNED])` */
  baseText: string;

  /** The rule's code. @example "T006" */
  code: string;

  /** The record now. @example `concept([...HELD, ...SIGNED])` */
  text: string;
}): string[] {
  const { baseText, code, text } = params;
  const file: CheckedFile = {
    ...readCheckedFile({
      baseText,
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      text,
    }),
    moves: MOVES,
  };

  return buildTrustRules(undefined)
    .filter((rule) => rule.code === code)
    .flatMap((rule) => rule.checkFile?.(file) ?? [])
    .map(({ message }) => message);
}

/** Swap the first line that opens with some text and the line after it. */
function swapLines(params: {
  /** How the first line opens. @example "title" */
  first: string;

  /** The record. @example `concept(["title: A", "description: B"])` */
  text: string;
}): string {
  const { first, text } = params;
  const lines = text.split("\n");
  const index = lines.findIndex((line) => line.startsWith(first));

  return [
    ...lines.slice(0, index),
    ...lines.slice(index, index + 2).reverse(),
    ...lines.slice(index + 2),
  ].join("\n");
}

describe("T006 and the edits that need no re-stamp", () => {
  const held = concept([...HELD, ...SIGNED]);

  test.each(RESTAMP_EXCEPTION_LIST.map(({ bare }) => ({ bare })))(
    "passes $bare",
    ({ bare }) => {
      // Given - the edit the agent rules name, so a new one needs a row here
      const edits = Object.entries(EDITS).filter(([name]) =>
        bare.startsWith(name)
      );

      expect(edits).toHaveLength(1);

      // When - it's made to a signed-off record, with no re-stamp
      const text = edits.reduce((before, [, edit]) => edit(before), held);

      // Then - it's a real edit, and T006 passes it
      expect(text).not.toBe(held);

      expect(
        findMessages({ baseText: held, code: "T006", text })
      ).toStrictEqual([]);
    }
  );

  test.each([
    {
      description: "quotes",
      edit: (text: string) => text.replace("title: A\n", "title: 'A'\n"),
    },
    {
      description: "a list's layout",
      edit: (text: string) => text.replace("tags: [a]", "tags:\n  - a"),
    },
    {
      description: "the order of the keys",
      edit: (text: string) => swapLines({ first: "title", text }),
    },
    {
      description: "a blank line at the end of the body",
      edit: (text: string) => `${text}\n`,
    },
  ])("passes $description, as the merge driver does", ({ edit }) => {
    // Given - an edit to a signed-off record
    const text = edit(held);

    expect(text).not.toBe(held);

    // When/Then - the merge driver calls it trivial, and T006 passes it
    expect(isTrivialRecordEdit({ after: text, before: held })).toBe(true);

    expect(findMessages({ baseText: held, code: "T006", text })).toStrictEqual(
      []
    );
  });

  test("names the same keys in T001, once the edit is re-stamped", () => {
    // Given - two keys edited
    const lines = HELD.map((line) =>
      line.replace("title: A", "title: B").replace("About A", "On A")
    );

    // When - the edit is checked as it is, then re-stamped as a draft
    const unstamped = findMessages({
      baseText: held,
      code: "T006",
      text: concept([...lines, ...SIGNED]),
    });
    const draft = findMessages({
      baseText: held,
      code: "T001",
      text: concept([...lines, ...RESTAMPED]),
    });

    // Then - the person is told of the same keys either way
    const named = "description and title in its frontmatter changed";

    expect(unstamped).toStrictEqual([expect.stringContaining(named)]);
    expect(draft).toStrictEqual([expect.stringContaining(named)]);
  });
});
