/*
 * A `fit` event is one line exactly when Prettier, at its defaults, keeps it
 * as one line, so a sign-off okf-tools writes never fights the formatter.
 *
 * - Each actor is measured at the widths either side of 80 columns, in ASCII,
 *   wide East Asian characters, emoji and combining marks.
 *
 * - A block event is one Prettier keeps as it is, at any width.
 */

import { format } from "prettier";
import { describe, expect, test } from "vitest";

import { record } from "#test/records";

import { verifyRecord } from "./edit.ts";
import {
  EVENT_LAYOUTS,
  type EventLayout,
  isBlockEvent,
  writeListItem,
} from "./event-layout.ts";
import { touchRecord } from "./touch.ts";

/** A 50-character actor, naming the person beside a username. */
const LONG_BY = "human:TrazomGnagflow1756 (Wolfgang Amadeus Mozart)";

/** The sign-off and re-stamp times, in turn, each later than the last. */
const TIMES = [
  "2026-12-17T10:00:00Z",
  "2026-12-17T11:00:00Z",
  "2026-12-17T12:00:00Z",
  "2026-12-17T13:00:00Z",
  "2026-12-17T14:00:00Z",
] as const;

/** A fabricated sign-off time, quoted as okf-tools writes it. */
const AT = '"2026-12-17T10:00:00Z"';

/** The two forms okf-tools writes an `at` in: to the second, and to the ms. */
const AT_FORMS = [AT, '"2026-12-17T10:00:00.123Z"'] as const;

/** The units an actor's name is built from, one per script measured. */
const UNITS = ["a", "漢", "😀", "©", "é"] as const;

/** Every unit, with each form of `at`. */
const CASES = UNITS.flatMap((unit) => AT_FORMS.map((at) => ({ at, unit })));

/** Prettier's options for a Markdown file at its defaults. */
const PARSER = { parser: "markdown" } as const;

/** How many units of each kind an actor holds, spanning the 80-column line. */
const COUNTS = Array.from({ length: 50 }, (_, index) => index + 1);

/** Write a record whose `verified` list holds one event, as okf-tools does. */
function writeRecord(params: {
  /** The sign-off time, quoted. @example '"2026-12-17T10:00:00Z"' */
  at: string;

  /** The actor's name, after `human:`. @example "a" */
  by: string;

  /** How the event is laid out. @example "fit" */
  layout: EventLayout;
}): string {
  const { at, by, layout } = params;
  const event = {
    fields: [
      ["by", `"human:${by}"`],
      ["at", at],
    ],
    layout,
  } as const;

  const item = writeListItem({ event, indent: "  ", lineBreak: "\n" });

  return `---\nverified:${item}\n---\n`;
}

describe("writeListItem with Prettier", () => {
  test.each(CASES)(
    "writes one line exactly when Prettier keeps it, for $unit at $at",
    async ({ at, unit }) => {
      // Given - an actor of each length, written to fit
      const records = COUNTS.map((count) =>
        writeRecord({ at, by: unit.repeat(count), layout: EVENT_LAYOUTS.fit })
      );

      // When - running Prettier over each, and laying them out as one line
      const kept = await Promise.all(
        records.map(async (text) => text === (await format(text, PARSER)))
      );

      const lines = COUNTS.map((count) =>
        writeRecord({ at, by: unit.repeat(count), layout: EVENT_LAYOUTS.line })
      );

      const oneLineKept = await Promise.all(
        lines.map(async (text) => text === (await format(text, PARSER)))
      );

      const blocks = COUNTS.map((count) =>
        isBlockEvent({
          event: {
            fields: [
              ["by", `"human:${unit.repeat(count)}"`],
              ["at", at],
            ],
            layout: EVENT_LAYOUTS.fit,
          },
          prefix: "  - ",
        })
      );

      // Then - every record kept, and one line chosen exactly when it's kept
      expect(kept.every(Boolean)).toBe(true);
      expect(blocks.map((isBlock) => !isBlock)).toStrictEqual(oneLineKept);
      expect(blocks).toContain(true);
      expect(blocks).toContain(false);
    }
  );
});

describe("verifyRecord with Prettier between sign-offs", () => {
  test.each(["block", "inline", "match"] as const)(
    "signs a long actor off three times, under %s",
    async (style) => {
      // Given - a draft
      let text = record([
        "status: draft",
        "generated: { by: claude-code/2.1.0, at: 2026-12-16T10:00:00Z }",
      ]);

      const outcomes: boolean[] = [];

      // When - signing it off, re-stamping it between, Prettier after each
      for (const [index, at] of TIMES.entries()) {
        const result =
          index % 2 === 0
            ? verifyRecord({ at, style, text, verifiedBy: LONG_BY })
            : touchRecord({
                at,
                by: "claude-code/2.1.0",
                reason: undefined,
                shouldDraft: true,
                style,
                text,
              });

        outcomes.push(result.isOk);
        text = await format(result.isOk ? result.text : text, PARSER);
      }

      // Then - every step accepted, and three events kept
      expect(outcomes).toStrictEqual(TIMES.map(() => true));
      expect(text.match(/human:TrazomGnagflow1756/gu)).toHaveLength(3);
    }
  );
});
