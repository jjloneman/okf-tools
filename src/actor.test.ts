import { describe, expect, test } from "vitest";
import { parse } from "yaml";

import { inPackageJson } from "#test/config-files";

import {
  describeBadActor,
  escapeUnwritable,
  hasUnwritableCharacter,
  isActor,
  isSameActor,
  normalizeActor,
} from "./actor.ts";
import { verifyRecord } from "./frontmatter/edit.ts";
import { readLatestByActor, readRecordSummary } from "./frontmatter/read.ts";
import { touchRecord } from "./frontmatter/touch.ts";
import { findSigner } from "./signing-actors.ts";

/** A combining acute accent, which follows the letter it marks. */
const ACUTE = String.fromCodePoint(0x3_01);

/** The right-to-left override, which shows the text after it backwards. */
const RIGHT_TO_LEFT_OVERRIDE = String.fromCodePoint(0x20_2e);

/** The zero-width joiner, which Devanagari and other scripts need. */
const ZERO_WIDTH_JOINER = String.fromCodePoint(0x20_0d);

/** A record a sign-off and a re-stamp are made on. */
const RECORD = [
  "---",
  "type: Decision",
  "status: draft",
  "generated: { by: claude-code/model, at: 2026-10-01T15:00:00Z }",
  "---",
  "",
  "Body.",
  "",
].join("\n");

/** Actors in other scripts, and holding what YAML reads as syntax unquoted. */
const ACTORS = [
  "human:José García",
  `human:Jose${ACUTE} Garci${ACUTE}a`,
  "human:Иван Петров",
  `human:रा${ZERO_WIDTH_JOINER}म`,
  "human:O'Brien",
  "human:Smith, Jr.",
  "human:a #b",
  'human:a "b" \\c',
  "process:nightly job",
];

/** The time each sign-off is made at. */
const SIGNED_AT = "2026-10-02T13:30:00Z";

describe("isActor", () => {
  test.each([
    { actor: "human:jjloneman", description: "a person" },
    { actor: "claude-code/2.1.316", description: "a producer and version" },
    {
      actor: "reference_agent/gemini 2.5",
      description: "a version with a space",
    },
    { actor: "1password/8", description: "a producer starting with a digit" },
    { actor: "acme:x", description: "a scheme OKF doesn't define" },
    { actor: "человек:Иван", description: "a scheme in another script" },
    ...ACTORS.map((actor) => ({ actor, description: actor })),
  ])("accepts $description", ({ actor }) => {
    // When/Then - an actor
    expect(isActor(actor)).toBe(true);
  });

  test.each([
    { actor: "jjloneman", description: "a name with no scheme or producer" },
    { actor: "human:", description: "an empty id" },
    { actor: "claude-code/", description: "an empty version" },
    { actor: ":x", description: "an empty scheme" },
    { actor: "/1", description: "an empty producer" },
    { actor: "12:30", description: "a scheme starting with a digit" },
    { actor: "jj loneman:x", description: "a scheme with a space" },
    { actor: "human:a\nb", description: "a line break" },
    { actor: "human:a\tb", description: "a tab" },
    {
      actor: `human:a${String.fromCodePoint(0x85)}b`,
      description: "a C1 control character",
    },
    {
      actor: `human:a${String.fromCodePoint(0x20_28)}b`,
      description: "a line separator",
    },
    {
      actor: `human:a${String.fromCodePoint(0x20_29)}b`,
      description: "a paragraph separator",
    },
    {
      actor: `human:${RIGHT_TO_LEFT_OVERRIDE}x`,
      description: "a bidirectional override",
    },
    {
      actor: `human:${String.fromCodePoint(0x20_66)}x`,
      description: "a bidirectional isolate",
    },
    {
      actor: `human:${String.fromCharCode(0xd8_00)}`,
      description: "half a surrogate pair",
    },
  ])("refuses $description", ({ actor }) => {
    // When/Then - not an actor
    expect(isActor(actor)).toBe(false);
  });
});

describe("escapeUnwritable", () => {
  test("escapes what can't reach a terminal, keeping the rest", () => {
    // Given/When/Then - a C1 control, a bidi override and a line separator
    expect(escapeUnwritable('{"a\u009b":"b\u202e\u2028é"}')).toBe(
      String.raw`{"a\u009b":"b\u202e\u2028é"}`
    );
  });
});

describe("hasUnwritableCharacter", () => {
  test.each([
    { description: "a letter outside the BMP", value: "human:😀", want: false },
    {
      description: "a zero-width joiner",
      value: `a${ZERO_WIDTH_JOINER}`,
      want: false,
    },
    {
      description: "a delete",
      value: `a${String.fromCodePoint(0x7f)}`,
      want: true,
    },
  ])("says $want for $description", ({ value, want }) => {
    // When/Then - whether a writer would have to escape it
    expect(hasUnwritableCharacter(value)).toBe(want);
  });
});

describe("normalizeActor", () => {
  test("composes an accent typed as two characters", () => {
    // When/Then - one character, as NFC writes it
    expect(normalizeActor(`human:Jose${ACUTE}`)).toBe("human:José");
  });
});

describe("isSameActor", () => {
  test.each([
    {
      actor: "human:José",
      description: "an accent composed and decomposed",
      other: `human:Jose${ACUTE}`,
      want: true,
    },
    {
      actor: "human:José",
      description: "two people",
      other: "human:Jose",
      want: false,
    },
  ])("says $want for $description", ({ actor, other, want }) => {
    // When/Then - the same actor or not
    expect(isSameActor({ actor, other })).toBe(want);
  });
});

describe("readLatestByActor", () => {
  test("counts an accent typed two ways as one signer", () => {
    // Given - one signer's two sign-offs, the later with a decomposed accent
    const earlier = { at: "2026-10-01T09:00:00Z", by: "human:José" };
    const later = { at: "2026-10-02T09:00:00Z", by: `human:Jose${ACUTE}` };

    // When/Then - only the later one is a sign-off
    expect(readLatestByActor([earlier, later])).toStrictEqual([later]);
  });
});

describe("describeBadActor", () => {
  test("escapes what it can't print", () => {
    // When/Then - the override shown as an escape, not applied
    expect(describeBadActor(`human:${RIGHT_TO_LEFT_OVERRIDE}x`)).toBe(
      String.raw`"human:\u202ex" isn't an actor a record can hold, such as human:jjloneman.`
    );
  });
});

describe("an actor written and read back", () => {
  test.each(ACTORS.map((actor) => ({ actor })))(
    "signs off and re-stamps as $actor",
    ({ actor }) => {
      // Given - the actor, composed, as a writer stores it
      const composed = actor.normalize("NFC");

      // When - signing the record off, then re-stamping it, as that actor
      const verified = verifyRecord({
        at: SIGNED_AT,
        text: RECORD,
        verifiedBy: actor,
      });
      const text = verified.isOk ? verified.text : "";
      const touched = touchRecord({
        at: SIGNED_AT,
        by: actor,
        reason: undefined,
        shouldDraft: false,
        text,
      });

      // Then - every YAML reader reads both back as written, composed
      const frontmatter = (touched.isOk ? touched.text : "").split("---")[1];

      for (const version of ["1.1", "1.2"] as const) {
        expect(parse(frontmatter ?? "", { version })).toMatchObject({
          generated: { at: SIGNED_AT, by: composed },
          verified: { at: SIGNED_AT, by: composed },
        });
      }

      // Then - the sign-off counts for the actor, however it's typed
      expect(
        readRecordSummary({ text, verifiedBy: composed })?.verifiedAt
      ).toBe(SIGNED_AT);

      expect(
        readRecordSummary({ text, verifiedBy: composed.normalize("NFD") })
          ?.verifiedAt
      ).toBe(SIGNED_AT);
    }
  );

  test.each(ACTORS.map((actor) => ({ actor })))(
    "maps a GitHub login to $actor, composed",
    ({ actor }) => {
      // Given - okf.signers mapping a login to the actor
      const files = inPackageJson(
        JSON.stringify({ okf: { signers: { jjloneman: actor } } })
      );

      // When/Then - the actor, composed, as a sign-off writes it
      expect(findSigner({ files, login: "JJLoneman" })).toStrictEqual({
        isOk: true,
        value: actor.normalize("NFC"),
      });
    }
  );
});
