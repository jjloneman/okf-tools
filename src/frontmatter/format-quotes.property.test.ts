/*
 * Property tests for `quoteRecord`: generate text values, let the yaml
 * package write them as it likes, plain where it can, and check that
 * quoting keeps every meaning.
 *
 * - Every value the package wrote as text must still read as the same text,
 *   by the YAML 1.2 core schema, once quoted.
 *
 * - Nothing the rules cover may be left unquoted, and nothing refused, since
 *   the package writes a value plain only when it reads back as text.
 *
 * - A record the package writes that okf-tools' parser refuses, such as a
 *   flow mapping's plain value folded over a blank line, is skipped: quoting
 *   refuses it whole, which `format-quotes.test.ts` covers.
 *
 * - So is one that doesn't read back as the values written, such as `" \n"`,
 *   which the package writes as a block scalar that reads as `"\n"`.
 *
 * - The seed is fixed so CI is deterministic; a failure prints its seed and
 *   path, which `RUN_OPTIONS` takes to replay it.
 */

import fc from "fast-check";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, test } from "vitest";
import { Document, isMap, parseDocument } from "yaml";

import { splitFrontmatter } from "./fence.ts";
import { findUnquoted, quoteRecord } from "./format-quotes.ts";
import { findAmbiguity } from "./meaning.ts";
import { parseFrontmatter } from "./shared.ts";

/** The record's values, as the generator picks them. */
type RecordModel = {
  /** The `generated` stamp's `at`. @example "2026-12-14T00:00:00Z" */
  at: string;

  /** The `generated` stamp's `by`. @example "human:Ada, Jr." */
  by: string;

  /** The record's `description`. @example "A: b # c" */
  description: string;

  /** Whether `generated` is written as a flow mapping. @example true */
  isFlow: boolean;

  /** The record's `title`. @example "1.0" */
  title: string;
};

/** The body every generated record ends with. */
const BODY = "\n# Body\n";

/** Characters that change how YAML reads a plain value, with some text. */
const UNITS = [
  "a",
  "Z",
  "é",
  "1",
  ".",
  " ",
  ":",
  "#",
  ",",
  "-",
  "[",
  "{",
  "&",
  "*",
  "!",
  "|",
  ">",
  "'",
  '"',
  "\\",
  "\t",
  "\n",
  "~",
  "true",
  "null",
  "0x1",
];

/** Text made of the units that change how YAML reads a value. */
const TEXT = fc.oneof(
  fc.string({ unit: fc.constantFrom(...UNITS) }),
  fc.string({ unit: "grapheme" })
);

/** Fixed so CI is deterministic; put a failure's seed and path here. */
const RUN_OPTIONS = { numRuns: 400, seed: 401 };

/** Read a record's frontmatter by the YAML 1.2 core schema. */
function readCore(text: string): unknown {
  return parseDocument(splitFrontmatter(text)?.text ?? "", {
    schema: "core",
  }).toJS();
}

/** Write a record whose values the yaml package lays out itself. */
function writeRecord(model: RecordModel): string {
  const doc = new Document({
    description: model.description,
    generated: { at: model.at, by: model.by },
    title: model.title,
  });
  const generated = doc.get("generated", true);

  if (isMap(generated)) {
    generated.flow = model.isFlow;
  }

  return `---\n${doc.toString({ lineWidth: 0 })}---\n${BODY}`;
}

describe("quoteRecord, over generated values", () => {
  test("keeps every value's text, and leaves none unquoted", () => {
    fc.assert(
      fc.property(
        fc.record({
          at: TEXT,
          by: TEXT,
          description: TEXT,
          isFlow: fc.boolean(),
          title: TEXT,
        }),
        (model) => {
          // Given - a record the yaml package wrote, and reads back as written
          const text = writeRecord(model);
          const written = parseFrontmatter(splitFrontmatter(text)?.text ?? "");
          const expected = {
            description: model.description,
            generated: { at: model.at, by: model.by },
            title: model.title,
          };

          fc.pre(
            written.errors.length === 0 &&
              findAmbiguity(written) === undefined &&
              isDeepStrictEqual(readCore(text), expected)
          );

          // When - quoting every value the rules cover
          const result = quoteRecord({
            shouldQuoteText: true,
            shouldQuoteTrust: true,
            text,
          });

          // Then - each value reads as the same text, by the core schema
          expect(result.refusals).toStrictEqual([]);
          expect(readCore(result.text)).toStrictEqual(expected);

          const quoted = splitFrontmatter(result.text)?.text ?? "";

          expect(
            findUnquoted({
              map: parseFrontmatter(quoted).contents,
              shouldQuoteText: true,
              shouldQuoteTrust: true,
              text: quoted,
            })
          ).toStrictEqual([]);

          expect(result.text.endsWith(`---\n${BODY}`)).toBe(true);
        }
      ),
      RUN_OPTIONS
    );
  });
});
