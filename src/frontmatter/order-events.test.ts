import fc from "fast-check";
import { describe, expect, test } from "vitest";

import type { Event } from "./verified-events.ts";

import { mergeVerified } from "./merge-verified.ts";
import { orderEvents } from "./order-events.ts";

/** The record's lines above `verified`, the same on every side. */
const HEAD = ["---", "type: Decision", "status: draft"];

/** The record's lines below its frontmatter. */
const TAIL = ["---", "# Title", ""];

/** The day each event's time falls on. */
const DAY = "2026-10-02";

/** The seed every run generates the same lists from. */
const SEED = 537;

/** How many pairs of lists each run merges. */
const RUN_COUNT = 1000;

/** The same event as the merge writes an added one, every value quoted. */
function added(id: string, hour: string): string {
  return `{ by: "human:${id}", at: "${DAY}T${hour}:00:00Z" }`;
}

/** An event by `human:<id>` at an hour of `DAY`, as a list item holds it. */
function at(id: string, hour: string): string {
  return `{ by: human:${id}, at: ${DAY}T${hour}:00:00Z }`;
}

/** An event for `orderEvents`, whose fields it never reads. */
function toEvent(params: {
  /** Its identity. @example "a" */
  identity: string;

  /** Its time, or `undefined` for one that can't be read. @example 3 */
  millis: number | undefined;
}): Event {
  return { fields: [], ...params };
}

/** A `verified` list of these events, one line each. */
function toList(events: readonly string[]): string[] {
  return ["verified:", ...events.map((event) => `  - ${event}`)];
}

/** A fabricated record whose `verified` is these lines, after `HEAD`. */
function withVerified(lines: readonly string[]): string {
  return [...HEAD, ...lines, ...TAIL].join("\n");
}

describe("mergeVerified's order", () => {
  test.each([
    {
      base: [at("o", "01")],
      description: "puts their earlier event before our later one",
      expected: [at("o", "01"), added("t", "03"), at("a", "05")],
      ours: [at("o", "01"), at("a", "05")],
      theirs: [at("o", "01"), at("t", "03")],
    },
    {
      base: [at("o", "01")],
      description: "weaves several events from each side",
      expected: [
        at("o", "01"),
        added("t", "02"),
        at("a", "03"),
        added("t", "04"),
        at("a", "05"),
        added("t", "06"),
      ],
      ours: [at("o", "01"), at("a", "03"), at("a", "05")],
      theirs: [at("o", "01"), at("t", "02"), at("t", "04"), at("t", "06")],
    },
    {
      base: [at("o", "01"), at("y", "05")],
      description: "keeps an order an earlier merge of the same branch made",
      expected: [at("o", "01"), at("x", "03"), at("y", "05"), added("z", "07")],
      ours: [at("o", "01"), at("x", "03"), at("y", "05")],
      theirs: [at("o", "01"), at("y", "05"), at("z", "07")],
    },
    {
      base: [at("o", "05"), at("p", "02")],
      description: "leaves the ancestor's events in the order it had",
      expected: [at("o", "05"), at("p", "02"), added("t", "03"), at("a", "04")],
      ours: [at("o", "05"), at("p", "02"), at("a", "04")],
      theirs: [at("o", "05"), at("p", "02"), at("t", "03")],
    },
    {
      base: [],
      description: "puts ours first when both were made at once",
      expected: [at("b", "03"), added("a", "03"), at("c", "04")],
      ours: [at("b", "03"), at("c", "04")],
      theirs: [at("a", "03")],
    },
    {
      base: [at("o", "01")],
      description: "never re-sorts the other side's own events",
      expected: [at("o", "01"), added("t", "04"), added("t", "02")],
      ours: [at("o", "01")],
      theirs: [at("o", "01"), at("t", "04"), at("t", "02")],
    },
    {
      base: [],
      description: "puts an event whose time can't be read last",
      expected: [at("a", "05"), '{ by: "human:t", at: "soon" }'],
      ours: [at("a", "05")],
      theirs: ["{ by: human:t, at: soon }"],
    },
    {
      base: [],
      description: "puts no event before one whose time can't be read",
      expected: ["{ by: human:a, at: soon }", added("t", "03"), at("a", "05")],
      ours: ["{ by: human:a, at: soon }", at("a", "05")],
      theirs: [at("t", "03")],
    },
    {
      base: [],
      description: "reads a day alone as its start, in UTC",
      expected: [
        `{ by: "human:t", at: "${DAY}T01:30:00+02:00" }`,
        `{ by: human:a, at: ${DAY} }`,
      ],
      ours: [`{ by: human:a, at: ${DAY} }`],
      theirs: [`{ by: human:t, at: ${DAY}T01:30:00+02:00 }`],
    },
  ])("$description", ({ base, expected, ours, theirs }) => {
    // Given - the ancestor's events, and each side's
    const text = withVerified(toList(ours));

    // When - merging, with our `verified` restored in the merged record
    const merged = mergeVerified({
      base: base.length > 0 ? withVerified(toList(base)) : withVerified([]),
      ours: text,
      text,
      theirs: withVerified(toList(theirs)),
    });

    // Then - each added event where its time falls
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified(toList(expected)),
    });
  });

  test.each([
    {
      description: "a bare event, which becomes a list",
      expected: toList([added("t", "03"), at("a", "05")]),
      ours: [`verified: ${at("a", "05")}`],
    },
    {
      description: "an inline list",
      expected: [
        `verified: [ ${at("a", "02")}, ${added("t", "03")}, ${at("a", "05")} ]`,
      ],
      ours: [`verified: [ ${at("a", "02")}, ${at("a", "05")} ]`],
    },
    {
      description: "an inline list wrapped over lines",
      expected: [
        "verified:",
        "  [",
        `    ${added("t", "03")},`,
        `    ${at("a", "05")},`,
        "  ]",
      ],
      ours: ["verified:", "  [", `    ${at("a", "05")},`, "  ]"],
    },
    {
      description: "block mappings under wide markers",
      expected: [
        "verified:",
        '  - by: "human:t"',
        `    at: "${DAY}T03:00:00Z"`,
        "  -   by: human:a",
        `      at: ${DAY}T05:00:00Z`,
      ],
      ours: ["verified:", "  -   by: human:a", `      at: ${DAY}T05:00:00Z`],
    },
    {
      description: "a block mapping on the line after its marker",
      expected: [
        "verified:",
        '  - by: "human:t"',
        `    at: "${DAY}T03:00:00Z"`,
        "  -",
        "    by: human:a",
        `    at: ${DAY}T05:00:00Z`,
      ],
      ours: ["verified:", "  -", "    by: human:a", `    at: ${DAY}T05:00:00Z`],
    },
    {
      description: "a list that isn't indented",
      expected: ["verified:", `- ${added("t", "03")}`, `- ${at("a", "05")}`],
      ours: ["verified:", `- ${at("a", "05")}`],
    },
    {
      description: "a block scalar that ends an event",
      expected: [
        "verified:",
        '  - by: "human:t"',
        `    at: "${DAY}T03:00:00Z"`,
        "  - by: human:a",
        `    at: ${DAY}T05:00:00Z`,
        "    note: |",
        "      checked",
      ],
      ours: [
        "verified:",
        "  - by: human:a",
        `    at: ${DAY}T05:00:00Z`,
        "    note: |",
        "      checked",
      ],
    },
  ])("moves their event ahead in $description", ({ expected, ours }) => {
    // Given - our later event laid out that way, and their earlier one
    const text = withVerified([...ours, "title: T"]);

    // When - merging, with no ancestor's events
    const merged = mergeVerified({
      base: withVerified(["title: T"]),
      ours: text,
      text,
      theirs: withVerified([`verified: ${at("t", "03")}`, "title: T"]),
    });

    // Then - theirs first, and ours with its own bytes
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified([...expected, "title: T"]),
    });
  });

  test("keeps a record's CRLF line breaks", () => {
    // Given - a record with CRLF line breaks on every side
    const toRecord = (lines: readonly string[]): string =>
      withVerified(lines).replaceAll("\n", "\r\n");
    const ours = toRecord(toList([at("a", "05")]));

    // When - merging their earlier event
    const merged = mergeVerified({
      base: toRecord([]),
      ours,
      text: ours,
      theirs: toRecord(toList([at("t", "03")])),
    });

    // Then - it goes first, on a line of its own
    expect(merged).toStrictEqual({
      isOk: true,
      value: toRecord(toList([added("t", "03"), at("a", "05")])),
    });
  });

  test("leaves their event last when moving it would change ours", () => {
    // Given - our event ending in a block scalar that keeps its blank lines,
    // above one they took out, with a blank line after the list
    const kept = ["  - by: human:a", `    at: ${DAY}T05:00:00Z`];
    const note = ["    note: |+", "      checked"];
    const revoked = `  - ${at("o", "01")}`;
    const ours = withVerified([
      "verified:",
      ...kept,
      ...note,
      revoked,
      "",
      "title: T",
    ]);

    // When - merging their earlier event
    const merged = mergeVerified({
      base: withVerified([`verified: ${at("o", "01")}`, "title: T"]),
      ours,
      text: ours,
      theirs: withVerified([`verified: ${at("t", "03")}`, "title: T"]),
    });

    // Then - it's merged after ours, since the blank line would join our note
    expect(merged).toStrictEqual({
      isOk: true,
      value: withVerified([
        "verified:",
        ...kept,
        ...note,
        '  - by: "human:t"',
        `    at: "${DAY}T03:00:00Z"`,
        "",
        "title: T",
      ]),
    });
  });
});

describe("orderEvents", () => {
  test("merges two lists in time order into one in time order", () => {
    // Given - pairs of lists of times, some equal, each sorted, with the
    // current side's first few events the ancestor's, which both sides hold
    const times = fc.array(fc.nat({ max: 20 }), { maxLength: 8 });
    const toEvents = (side: string, millis: readonly number[]): Event[] =>
      [...millis]
        .sort((first, second) => first - second)
        .map((time, index) =>
          toEvent({ identity: `${side}${String(index)}`, millis: time })
        );

    fc.assert(
      fc.property(times, times, times, (base, own, other) => {
        const shared = toEvents("base", base);
        const toSide = (events: readonly Event[]): Event[] =>
          [...shared, ...events].sort(
            (first, second) => Number(first.millis) - Number(second.millis)
          );
        const kept = toSide(toEvents("ours", own));
        const addedEvents = toEvents("theirs", other);

        // When - placing theirs among ours
        const ordered = orderEvents({
          added: addedEvents,
          kept,
          theirs: toSide(addedEvents),
        });

        // Then - every event, in time order, with ours in the order it had
        expect(ordered.map(({ millis }) => millis)).toStrictEqual(
          [...kept, ...addedEvents]
            .map(({ millis }) => millis)
            .sort((first, second) => Number(first) - Number(second))
        );

        expect(ordered.filter((event) => kept.includes(event))).toStrictEqual(
          kept
        );
      }),
      { numRuns: RUN_COUNT, seed: SEED }
    );
  });
});
