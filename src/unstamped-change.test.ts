import { describe, expect, test } from "vitest";

import { concept } from "#test/records";

import type { ContentMoves } from "./content-keys.ts";

import { readCheckedFile } from "./check-file.ts";
import { checkUnstampedChange, nameKeys } from "./unstamped-change.ts";

/** A `generated` a month before the sign-offs below. */
const GENERATED =
  "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }";

/** A current sign-off by a person. */
const SIGNED = "verified: [{ by: human:a, at: 2026-10-02T15:00:00Z }]";

/** How a finding ends, once it has said what changed. */
const ENDING =
  "changed since the base branch beyond formatting, whitespace and link repair, but human:a's sign-off at 2026-10-02T15:00:00Z, from before the change, still counts";

/** What a finding tells its reader to do. */
const ADVICE = "re-stamp generated with okf touch, and sign it off again";

/** Run `T006` over `kb/a.md`, each finding as `line: message`. */
function findHits(params: {
  /** The record on the base. @example `concept([GENERATED, SIGNED])` */
  baseText: string | undefined;

  /** Where the files it names went. @example `{ isIncomplete: true, … }` */
  moves?: ContentMoves;

  /** The record. @example `concept([GENERATED, SIGNED])` */
  text: string;
}): string[] {
  const { baseText, moves, text } = params;

  return checkUnstampedChange({
    ...readCheckedFile({
      baseText,
      bundleDir: "kb",
      doesExist: () => true,
      filePath: "kb/a.md",
      text,
    }),
    moves,
  }).map(({ line, message }) => `${String(line)}: ${message}`);
}

describe("checkUnstampedChange", () => {
  const signed = concept(["status: stable", GENERATED, SIGNED]);
  const edited = `${signed}\nA new paragraph.\n`;

  test("fails a body changed since the base under the base's sign-off", () => {
    // When/Then - the error, on the generated line
    expect(findHits({ baseText: signed, text: edited })).toStrictEqual([
      "4: the body changed since the base branch beyond formatting, whitespace and link repair, but human:a's sign-off at 2026-10-02T15:00:00Z, from before the change, still counts; re-stamp generated with okf touch, and sign it off again",
    ]);
  });

  test("passes a body changed since a base copy whose frontmatter doesn't parse", () => {
    // Given - a base copy whose frontmatter is broken YAML
    const base = "---\ntype: [\n---\n\nThe old body.\n";

    // When/Then - no sign-off the base held, so nothing to report
    expect(findHits({ baseText: base, text: edited })).toStrictEqual([]);
  });

  test("fails a sign-off the base holds with its accent typed another way", () => {
    // Given - the base's sign-off decomposed, the head's composed
    const decomposed = `human:Jose${String.fromCodePoint(0x3_01)}`;
    const base = concept([
      "status: stable",
      GENERATED,
      `verified: { by: "${decomposed}", at: 2026-10-02T15:00:00Z }`,
    ]);
    const text = `${concept([
      "status: stable",
      GENERATED,
      'verified: { by: "human:José", at: 2026-10-02T15:00:00Z }',
    ])}\nA new paragraph.\n`;

    // When/Then - the same sign-off, still counting
    expect(findHits({ baseText: base, text })).toStrictEqual([
      "4: the body changed since the base branch beyond formatting, whitespace and link repair, but human:José's sign-off at 2026-10-02T15:00:00Z, from before the change, still counts; re-stamp generated with okf touch, and sign it off again",
    ]);
  });

  test("fails a change whose generated was removed, leaving the sign-off current", () => {
    // Given - the edit drops generated, so every sign-off counts again
    const text = `${concept(["status: stable", SIGNED])}\nA new paragraph.\n`;

    // When/Then - the error, on the first line
    expect(findHits({ baseText: signed, text })).toStrictEqual([
      "1: the body changed since the base branch beyond formatting, whitespace and link repair, but human:a's sign-off at 2026-10-02T15:00:00Z, from before the change, still counts; re-stamp generated with okf touch, and sign it off again",
    ]);
  });

  test.each([
    {
      baseText: undefined,
      description: "a record the base doesn't hold",
      text: edited,
    },
    {
      baseText: signed.replaceAll("\n", "\r\n"),
      description: "a body that changed only in its line breaks",
      text: signed,
    },
    {
      baseText: `${signed}\nSee [the record](a.md), as #10 says.\n`,
      description: "a link repaired and an issue linked, under the sign-off",
      text: `${signed}\nSee [the record](sub/a.md), as\n[#10] says.\n\n[#10]: https://github.com/o/r/issues/10\n`,
    },
    {
      baseText: concept(["status: stable", "tags: [cli]", GENERATED, SIGNED]),
      description: "a change to tags alone, which keeps generated",
      text: concept([
        "status: stable",
        "tags:",
        "  - cache",
        "  - cli",
        GENERATED,
        SIGNED,
      ]),
    },
    {
      baseText: signed,
      description: "a change re-stamped with a new generated.at",
      text: concept([
        "status: draft",
        "generated: { by: claude-code/1.0, at: 2026-10-03T15:00:00Z }",
        SIGNED,
      ]).concat("\nA new paragraph.\n"),
    },
    {
      baseText: concept([
        "status: stable",
        GENERATED,
        "verified:",
        "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
        "  - { by: human:a, at: 2026-10-03T15:00:00Z }",
      ]),
      description: "a change its signer signed off again on the branch",
      text: `${concept([
        "status: stable",
        GENERATED,
        "verified:",
        "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
        "  - { by: human:a, at: 2026-10-04T15:00:00Z }",
      ])}\nA new paragraph.\n`,
    },
    {
      baseText: concept(["status: draft", GENERATED]),
      description: "a change signed off on the branch",
      text: `${signed}\nA new paragraph.\n`,
    },
    {
      baseText: concept(["status: draft", GENERATED]),
      description: "a change no one has signed off",
      text: `${concept(["status: draft", GENERATED])}\nA new paragraph.\n`,
    },
  ])("passes $description", ({ baseText, text }) => {
    // When/Then - nothing
    expect(findHits({ baseText, text })).toStrictEqual([]);
  });

  test.each([
    {
      expected: "the description in its frontmatter",
      lines: ["description: B"],
      more: "",
    },
    {
      expected: "the description and title in its frontmatter",
      lines: ["description: B", "title: B"],
      more: "",
    },
    {
      expected: "the body, and the description in its frontmatter,",
      lines: ["description: B"],
      more: "\nMore.\n",
    },
    {
      expected: "the frontmatter",
      lines: ["description: A", "1: a", '"1": b'],
      more: "",
    },
    {
      expected: "the body and the frontmatter",
      lines: ["description: A", "1: a", '"1": b'],
      more: "\nMore.\n",
    },
  ])("says $expected changed", ({ expected, lines, more }) => {
    // Given - a signed-off record
    const baseText = concept(["description: A", GENERATED, SIGNED]);

    // When - its content changes with no re-stamp
    const text = `${concept([...lines, GENERATED, SIGNED])}${more}`;

    // Then - the finding names what did
    expect(findHits({ baseText, text })).toStrictEqual([
      expect.stringContaining(`: ${expected} ${ENDING}; ${ADVICE}`),
    ]);
  });

  test("says so for each sign-off that still counts", () => {
    // Given - two people's sign-offs
    const signed = [
      "verified:",
      "  - { by: human:a, at: 2026-10-02T15:00:00Z }",
      "  - { by: human:b, at: 2026-10-02T16:00:00Z }",
    ];

    // When - the description changes
    const hits = findHits({
      baseText: concept(["description: A", GENERATED, ...signed]),
      text: concept(["description: B", GENERATED, ...signed]),
    });

    // Then - one finding each
    expect(hits).toStrictEqual([
      expect.stringContaining("human:a's sign-off"),
      expect.stringContaining("human:b's sign-off"),
    ]);
  });

  test("passes a description changed and re-stamped", () => {
    // When/Then - the old sign-off no longer counts, so it claims nothing
    expect(
      findHits({
        baseText: concept(["description: A", GENERATED, SIGNED]),
        text: concept([
          "description: B",
          GENERATED.replace("10-01", "10-03"),
          SIGNED,
        ]),
      })
    ).toStrictEqual([]);
  });

  test("says when git couldn't tell where a path went", () => {
    // When - a source's path changed, and git couldn't be read
    const hits = findHits({
      baseText: concept(["superseded_by: b.md", GENERATED, SIGNED]),
      moves: {
        heldPaths: new Set(),
        isBaseRootRelative: false,
        isIncomplete: true,
        isRootRelative: false,
        listRenames: () => [],
        listSplits: () => [],
      },
      text: concept(["superseded_by: c.md", GENERATED, SIGNED]),
    });

    // Then - it still fails, and says what to check first
    expect(hits).toStrictEqual([
      `4: the superseded_by in its frontmatter ${ENDING}; git couldn't say where every file it names went, so first check that the change isn't only a path that follows one; ${ADVICE}`,
    ]);
  });
});

describe("nameKeys", () => {
  test("cuts a long list and a long name, and keeps a key on one line", () => {
    // Given - more keys than a message names, some hostile
    const keys = ["a\nb\u202ec", "d".repeat(50), "e", "f", "g", "h", "i", "j"];

    // When/Then - six, then a count
    expect(nameKeys({ keys })).toBe(
      `a b c, ${"d".repeat(40)}…, e, f, g, h, and 2 more`
    );
  });

  test("sets each name apart when it's told how", () => {
    // When/Then - the names alone, not the words between them
    expect(nameKeys({ format: (key) => `<${key}>`, keys: ["a", "b"] })).toBe(
      "<a> and <b>"
    );
  });
});
