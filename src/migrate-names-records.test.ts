import { describe, expect, test } from "vitest";

import { record } from "#test/records";

import {
  describeStray,
  keySignOff,
  planRecordMove,
  type RecordScan,
  scanRecord,
} from "./migrate-names-records.ts";

/** The actor every test moves, plain. */
const ACTOR = "human:ana-lima";

/** The time every fabricated sign-off holds. */
const AT = "2026-12-02T10:00:00Z";

/** The path every fabricated record is read from. */
const FILE_PATH = "kb/a.md";

/** The name every fabricated event is written with. */
const NAME = "Ana Lima";

/** An event in the old form, as a flow mapping with the given pairs after. */
function oldEvent(rest = ""): string {
  return `  - { by: "${ACTOR} (${NAME})", at: "${AT}"${rest} }`;
}

/** Scan a record with the given frontmatter lines. */
function scanLines(lines: readonly string[]): RecordScan {
  return scanRecord({ filePath: FILE_PATH, text: record(lines) });
}

describe("scanRecord", () => {
  test("reads an event in the old form, its at, and no problem", () => {
    // Given - a record with one event in the old form
    const text = record(["type: Decision", "verified:", oldEvent()]);

    // When - scanning it
    const scan = scanRecord({ filePath: FILE_PATH, text });

    // Then - the event, as its plain actor and name
    expect(scan).toStrictEqual({
      events: [{ actor: ACTOR, at: AT, index: 0, name: NAME }],
      filePath: FILE_PATH,
      plainSignOffs: new Set(),
      strays: [],
      text,
    });
  });

  test("composes a decomposed actor and name", () => {
    // Given - an event written decomposed (NFD)
    const by = "human:josé (José)";

    // When - scanning it
    const scan = scanLines([
      "type: Decision",
      `verified: { by: "${by}", at: "${AT}" }`,
    ]);

    // Then - both composed (NFC)
    expect(scan.events).toStrictEqual([
      { actor: "human:josé", at: AT, index: 0, name: "José" },
    ]);
  });

  test.each([
    {
      description: "the same name, quoted",
      expected: NAME,
      rest: `, x-okf-display-name: "${NAME}"`,
    },
    {
      description: "another name, plain",
      expected: "Bo",
      rest: ", x-okf-display-name: Bo",
    },
    {
      description: "null",
      expected: null,
      rest: ", x-okf-display-name: null",
    },
    {
      description: "a list, which isn't text",
      expected: null,
      rest: ", x-okf-display-name: [a]",
    },
  ])("reads the held name when it's $description", ({ expected, rest }) => {
    // When - scanning an event that already holds a display name
    const scan = scanLines(["type: Decision", "verified:", oldEvent(rest)]);

    // Then - the name it holds
    expect(scan.events[0]?.heldName).toStrictEqual(expected);
  });

  test("keeps plain sign-offs, and lists a by no actor reads as", () => {
    // Given - a plain sign-off, a by that isn't an actor, and entries with
    // no by, or that aren't mappings
    const scan = scanLines([
      "type: Decision",
      "verified:",
      `  - { by: "${ACTOR}", at: "${AT}" }`,
      `  - { by: "Ana Lima", at: "${AT}" }`,
      `  - { by: "human:ana(Ana)" }`,
      `  - { at: "${AT}" }`,
      "  - plain",
      `  - { by: [human:ana-lima], at: "${AT}" }`,
    ]);

    // Then - each plain pair, and the strays, one that isn't text
    expect(scan).toMatchObject({
      events: [],
      strays: [
        { by: "Ana Lima", index: 1 },
        { by: undefined, index: 5 },
      ],
    });

    expect([...scan.plainSignOffs]).toStrictEqual([
      keySignOff({ actor: ACTOR, at: AT }),
      keySignOff({ actor: "Ana Lima", at: AT }),
      keySignOff({ actor: "human:ana(Ana)", at: undefined }),
    ]);

    expect(scan.problem).toBeUndefined();
  });

  test.each([
    {
      description: "an alias as a verified item",
      lines: [
        `x: &e { by: "${ACTOR} (${NAME})", at: "${AT}" }`,
        "verified:",
        "  - *e",
      ],
      problem: "a `verified` item is an alias",
    },
    {
      description: "a by that spans several lines",
      lines: [
        "verified:",
        `  - by: "${ACTOR}`,
        `      (${NAME})"`,
        `    at: ${AT}`,
      ],
      problem: "a `verified` item's `by` spans several lines",
    },
    {
      description: "an anchor set twice",
      lines: ["a: &x 1", "b: &x 2", "verified:", oldEvent()],
      problem: "the anchor `&x` is set a second time",
    },
    {
      description: "a carriage return that doesn't end a line",
      lines: ["title: a\rb", "verified:", oldEvent()],
      problem:
        "the frontmatter holds a carriage return that doesn't end a line",
    },
  ])("says why it can't edit $description", ({ lines, problem }) => {
    // When - scanning a record whose layout the edits refuse
    const scan = scanLines(["type: Decision", ...lines]);

    // Then - the event, and why
    expect(scan.events).toHaveLength(1);
    expect(scan.problem).toBe(problem);
  });

  test.each([
    { description: "no frontmatter", text: "# Title\n" },
    { description: "frontmatter that isn't YAML", text: "---\na: [\n---\n" },
  ])("reads nothing from a record with $description", ({ text }) => {
    // When - scanning it
    const scan = scanRecord({ filePath: FILE_PATH, text });

    // Then - nothing
    expect(scan).toStrictEqual({
      events: [],
      filePath: FILE_PATH,
      plainSignOffs: new Set(),
      strays: [],
      text,
    });
  });
});

describe("planRecordMove", () => {
  test.each([
    {
      description: "an item of a flow list",
      expected: [
        "verified:",
        `  - { by: "${ACTOR}", at: "${AT}", x-okf-display-name: "${NAME}" }`,
      ],
      lines: ["verified:", oldEvent()],
    },
    {
      description: "a bare mapping",
      expected: [
        `verified: { by: "${ACTOR}", at: "${AT}", x-okf-display-name: "${NAME}" }`,
      ],
      lines: [`verified: { by: "${ACTOR} (${NAME})", at: "${AT}" }`],
    },
    {
      description: "a block mapping",
      expected: [
        "verified:",
        `  - by: "${ACTOR}"`,
        `    at: ${AT}`,
        `    x-okf-display-name: "${NAME}"`,
      ],
      lines: ["verified:", `  - by: ${ACTOR} (${NAME})`, `    at: ${AT}`],
    },
    {
      description: "an event already holding the same name",
      expected: [
        "verified:",
        `  - { by: "${ACTOR}", at: "${AT}", x-okf-display-name: "${NAME}" }`,
      ],
      lines: ["verified:", oldEvent(`, x-okf-display-name: "${NAME}"`)],
    },
    {
      description: "an event holding the same name unquoted",
      expected: [
        "verified:",
        `  - { by: "${ACTOR}", at: "${AT}", x-okf-display-name: "${NAME}" }`,
      ],
      lines: ["verified:", oldEvent(`, x-okf-display-name: ${NAME}`)],
    },
  ])("moves the name of $description", ({ expected, lines }) => {
    // Given - a record with that event
    const scan = scanLines(["type: Decision", ...lines]);

    // When - moving its actor
    const planned = planRecordMove({ actors: new Set([ACTOR]), scan });

    // Then - by plain, the name beside it, the body kept
    expect(planned).toStrictEqual({
      isOk: true,
      value: record(["type: Decision", ...expected]),
    });
  });

  test("moves only the given actors' events", () => {
    // Given - events by two actors
    const scan = scanLines([
      "type: Decision",
      "verified:",
      oldEvent(),
      `  - { by: "human:bo (Bo)", at: "${AT}" }`,
    ]);

    // When - moving one of them
    const planned = planRecordMove({ actors: new Set(["human:bo"]), scan });

    // Then - only theirs
    expect(planned).toStrictEqual({
      isOk: true,
      value: record([
        "type: Decision",
        "verified:",
        oldEvent(),
        `  - { by: "human:bo", at: "${AT}", x-okf-display-name: "Bo" }`,
      ]),
    });
  });

  test("plans nothing when no event is the given actors'", () => {
    // Given - an event by another actor
    const scan = scanLines(["type: Decision", "verified:", oldEvent()]);

    // When - moving someone else
    const planned = planRecordMove({ actors: new Set(["human:bo"]), scan });

    // Then - its text as it is
    expect(planned).toStrictEqual({ isOk: true, value: scan.text });
  });

  test("plans nothing for a scan whose text has no frontmatter", () => {
    // Given - a scan whose text has lost its frontmatter
    const scan = scanLines(["type: Decision", "verified:", oldEvent()]);

    // When - moving its actor
    const planned = planRecordMove({
      actors: new Set([ACTOR]),
      scan: { ...scan, text: "# Title\n" },
    });

    // Then - its text as it is
    expect(planned).toStrictEqual({ isOk: true, value: "# Title\n" });
  });

  test.each([
    {
      description: "the layout refuses its events",
      reason: "its events can't be read",
      scan: (): RecordScan =>
        scanLines([
          "type: Decision",
          `x: &e { by: "${ACTOR} (${NAME})", at: "${AT}" }`,
          "verified:",
          "  - *e",
        ]),
    },
    {
      description: "the event has no by",
      reason: "its events can't be read",
      scan: (): RecordScan => ({
        ...scanLines(["type: Decision", "verified:", `  - { at: "${AT}" }`]),
        events: [{ actor: ACTOR, at: AT, index: 0, name: NAME }],
      }),
    },
    {
      description: "the event has a key that isn't text",
      reason:
        "the signer's event has a key that isn't plain text, so its x-okf-display-name can't be found",
      scan: (): RecordScan =>
        scanLines(["type: Decision", "verified:", oldEvent(", [k]: v")]),
    },
    {
      description: "the edits would break the YAML",
      reason: "the edit would leave the frontmatter invalid YAML",
      scan: (): RecordScan => {
        const scan = scanLines(["type: Decision", "verified:", oldEvent()]);

        return { ...scan, events: [...scan.events, ...scan.events] };
      },
    },
  ])("refuses the move when $description", ({ reason, scan }) => {
    // When - moving the actor
    const planned = planRecordMove({ actors: new Set([ACTOR]), scan: scan() });

    // Then - why
    expect(planned).toStrictEqual({ isOk: false, reason });
  });
});

describe("describeStray", () => {
  test("quotes the value and names the form okf check accepts", () => {
    // When - describing a stray by
    const description = describeStray("Ana Lima");

    // Then - the value, and the form
    expect(description).toBe(
      `"Ana Lima" isn't an actor okf check accepts, such as human:<id>`
    );
  });

  test("says a by that isn't text isn't one", () => {
    // When - describing a by that isn't text
    const description = describeStray(undefined);

    // Then - why, and the form
    expect(description).toBe(
      "isn't text, so it isn't an actor okf check accepts, such as human:<id>"
    );
  });
});
