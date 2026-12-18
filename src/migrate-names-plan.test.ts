import { describe, expect, test } from "vitest";

import { record } from "#test/records";

import { planMove } from "./migrate-names-plan.ts";
import { type RecordScan, scanRecord } from "./migrate-names-records.ts";

/** The actor most tests move, plain. */
const ACTOR = "human:ana-lima";

/** The time every fabricated sign-off holds. */
const AT = "2026-12-02T10:00:00Z";

/** The file the config is read from. */
const CONFIG_SOURCE = "okf.config.json";

/** The name most events are written with. */
const NAME = "Ana Lima";

/** The actor most events are written as, in the old form. */
const NAMED = `${ACTOR} (${NAME})`;

/** A list event with the given `by`, and pairs after it. */
function event(by: string, rest = ""): string {
  return `  - { by: "${by}", at: "${AT}"${rest} }`;
}

/** The event `event` writes once it's moved, with the given name. */
function movedEvent(params: {
  /** The plain actor. @example "human:ana-lima" */
  actor: string;

  /** The name. @example "Ana Lima" */
  name: string;
}): string {
  const { actor, name } = params;

  return `  - { by: "${actor}", at: "${AT}", x-okf-display-name: "${name}" }`;
}

/** Scan a record at a path with the given `verified` lines. */
function scan(filePath: string, lines: readonly string[]): RecordScan {
  return scanRecord({
    filePath,
    text: record(["type: Decision", "verified:", ...lines]),
  });
}

describe("planMove", () => {
  test("moves every event of an actor, and the config's actors", () => {
    // Given - two records signed by the actor in the old form, and a config
    // that names them so too
    const scans = [
      scan("kb/a.md", [event(NAMED)]),
      scan("kb/b.md", [event(NAMED), event("human:bo")]),
    ];

    // When - planning the move
    const plan = planMove({
      block: {
        displayNames: { "human:bo": "Bo" },
        signers: { ana: NAMED, bo: "human:bo", count: 1 },
        verifiedBy: NAMED,
      },
      configSource: CONFIG_SOURCE,
      scans,
    });

    // Then - both records, the name added, the actors plain
    expect(plan).toStrictEqual({
      configChanges: {
        displayNames: { [ACTOR]: NAME, "human:bo": "Bo" },
        signers: { ana: ACTOR, bo: "human:bo", count: 1 },
        verifiedBy: ACTOR,
      },
      files: [
        {
          filePath: "kb/a.md",
          originalText: scans[0]?.text,
          text: record([
            "type: Decision",
            "verified:",
            movedEvent({ actor: ACTOR, name: NAME }),
          ]),
        },
        {
          filePath: "kb/b.md",
          originalText: scans[1]?.text,
          text: record([
            "type: Decision",
            "verified:",
            movedEvent({ actor: ACTOR, name: NAME }),
            event("human:bo"),
          ]),
        },
      ],
      left: [],
      movedCount: 2,
      shouldNoteSigners: true,
    });
  });

  test("changes nothing when nothing is in the old form", () => {
    // When - planning over plain events and a plain config
    const plan = planMove({
      block: {
        displayNames: { [ACTOR]: NAME },
        signers: { ana: ACTOR },
        verifiedBy: ACTOR,
      },
      configSource: CONFIG_SOURCE,
      scans: [scan("kb/a.md", [event(ACTOR)])],
    });

    // Then - no change, nothing left
    expect(plan).toStrictEqual({
      configChanges: {},
      files: [],
      left: [],
      movedCount: 0,
      shouldNoteSigners: false,
    });
  });

  test("leaves an actor written with two names", () => {
    // Given - the actor with one name in the config, and another in a record
    const scans = [scan("kb/a.md", [event(`${ACTOR} (Ana L.)`)])];

    // When - planning the move
    const plan = planMove({
      block: { verifiedBy: NAMED },
      configSource: CONFIG_SOURCE,
      scans,
    });

    // Then - both names reported, nothing moved, verifiedBy kept
    expect(plan).toStrictEqual({
      configChanges: {},
      files: [],
      left: [
        `${ACTOR} is written with 2 names, "${NAME}" in ${CONFIG_SOURCE}, "Ana L." in kb/a.md; write one name in each place by hand, then run okf migrate-names again.`,
        `"${NAMED}" stays in ${CONFIG_SOURCE}, since ${ACTOR}'s names stay where they are in the records too.`,
      ],
      movedCount: 0,
      shouldNoteSigners: false,
    });
  });

  test.each([
    { description: "another name", held: '"Bo"', quoted: '"Bo"' },
    { description: "null", held: "null", quoted: "null" },
  ])(
    "leaves an actor one of whose events already holds $description",
    ({ held, quoted }) => {
      // Given - two events by the actor, the second holding a display name,
      // and a third by another actor
      const scans = [
        scan("kb/a.md", [event(NAMED), event("human:bo (Bo)")]),
        scan("kb/b.md", [
          event(NAMED, `, x-okf-display-name: ${held}`),
          event(NAMED, ", x-okf-display-name: null"),
        ]),
      ];

      // When - planning the move
      const plan = planMove({ block: {}, configSource: CONFIG_SOURCE, scans });

      // Then - the first disagreement reported, only the other actor moved
      expect(plan).toMatchObject({
        configChanges: { displayNames: { "human:bo": "Bo" } },
        files: [{ filePath: "kb/a.md" }],
        left: [
          `kb/b.md: verified[0] already gives ${ACTOR} the x-okf-display-name ${quoted}, not "${NAME}"; make them agree by hand, then run okf migrate-names again.`,
        ],
        movedCount: 1,
      });
    }
  );

  test("leaves an event already holding a different name, once blocked", () => {
    // Given - an actor with two names, one event also holding a third
    const scans = [
      scan("kb/a.md", [
        event(NAMED, ', x-okf-display-name: "Bo"'),
        event(`${ACTOR} (Ana L.)`),
      ]),
    ];

    // When - planning the move
    const plan = planMove({ block: {}, configSource: CONFIG_SOURCE, scans });

    // Then - only the two names reported
    expect(plan.left).toStrictEqual([
      `${ACTOR} is written with 2 names, "${NAME}" in kb/a.md, "Ana L." in kb/a.md; write one name in each place by hand, then run okf migrate-names again.`,
    ]);

    expect(plan.files).toStrictEqual([]);
  });

  test("moves an event already holding the same name", () => {
    // Given - an event whose display name agrees
    const scans = [
      scan("kb/a.md", [event(NAMED, `, x-okf-display-name: "${NAME}"`)]),
    ];

    // When - planning the move
    const plan = planMove({ block: {}, configSource: CONFIG_SOURCE, scans });

    // Then - by rewritten, the name kept once
    expect(plan).toMatchObject({
      files: [
        {
          text: record([
            "type: Decision",
            "verified:",
            movedEvent({ actor: ACTOR, name: NAME }),
          ]),
        },
      ],
      left: [],
      movedCount: 1,
    });
  });

  test.each([
    {
      at: AT,
      description: "the same at",
      lines: [event(ACTOR), event(NAMED)],
    },
    {
      at: "no time",
      description: "no at",
      lines: [`  - { by: "${ACTOR}" }`, `  - { by: "${NAMED}" }`],
    },
  ])(
    "leaves a record already holding the plain actor at $description",
    ({ at, lines }) => {
      // Given - the plain sign-off and the old one, paired
      const scans = [scan("kb/a.md", lines)];

      // When - planning the move, verifiedBy in the old form
      const plan = planMove({
        block: { verifiedBy: NAMED },
        configSource: CONFIG_SOURCE,
        scans,
      });

      // Then - left, and verifiedBy kept old, with no name added
      expect(plan).toStrictEqual({
        configChanges: {},
        files: [],
        left: [
          `kb/a.md: it already holds ${ACTOR}'s sign-off at ${at}, so moving verified[1] would make it twice; remove one by hand; its names stay where they are.`,
          `"${NAMED}" stays in ${CONFIG_SOURCE}, since ${ACTOR}'s names stay where they are in the records too.`,
        ],
        movedCount: 0,
        shouldNoteSigners: false,
      });
    }
  );

  test("leaves a record whose layout the edits refuse", () => {
    // Given - an event by the actor reached through an alias, after another
    // record of theirs in the old form
    const aliased = scanRecord({
      filePath: "kb/a.md",
      text: record([
        "type: Decision",
        `x: &e { by: "${NAMED}", at: "${AT}" }`,
        "verified:",
        "  - *e",
      ]),
    });
    const scans = [scan("kb/b.md", [event(NAMED)]), aliased];

    // When - planning the move, the actor in signers
    const plan = planMove({
      block: { signers: { ana: NAMED } },
      configSource: CONFIG_SOURCE,
      scans,
    });

    // Then - the record read first stays too, and so does signers
    expect(plan).toStrictEqual({
      configChanges: {},
      files: [],
      left: [
        "kb/a.md: a `verified` item is an alias; its names stay where they are.",
        `"${NAMED}" stays in ${CONFIG_SOURCE}, since ${ACTOR}'s names stay where they are in the records too.`,
      ],
      movedCount: 0,
      shouldNoteSigners: false,
    });
  });

  test("reports no layout for a record whose actors are all left", () => {
    // Given - an actor written with two names, one of them through an alias
    const aliased = scanRecord({
      filePath: "kb/a.md",
      text: record([
        "type: Decision",
        `x: &e { by: "${NAMED}", at: "${AT}" }`,
        "verified:",
        "  - *e",
      ]),
    });
    const scans = [aliased, scan("kb/b.md", [event(`${ACTOR} (Ana L.)`)])];

    // When - planning the move
    const plan = planMove({ block: {}, configSource: CONFIG_SOURCE, scans });

    // Then - the two names alone
    expect(plan.left).toStrictEqual([
      `${ACTOR} is written with 2 names, "${NAME}" in kb/a.md, "Ana L." in kb/b.md; write one name in each place by hand, then run okf migrate-names again.`,
    ]);
  });

  test("leaves a record whose edit is refused", () => {
    // Given - an event with a key that isn't text
    const scans = [scan("kb/a.md", [event(NAMED, ", [k]: v")])];

    // When - planning the move
    const plan = planMove({ block: {}, configSource: CONFIG_SOURCE, scans });

    // Then - why, and nothing moved
    expect(plan).toMatchObject({
      files: [],
      left: [
        "kb/a.md: the signer's event has a key that isn't plain text, so its x-okf-display-name can't be found; its names stay where they are.",
      ],
      movedCount: 0,
    });
  });

  test("lists a by that isn't an actor, and still moves the rest", () => {
    // Given - a stray beside an event in the old form
    const scans = [scan("kb/a.md", [event("Ana Lima"), event(NAMED)])];

    // When - planning the move
    const plan = planMove({ block: {}, configSource: CONFIG_SOURCE, scans });

    // Then - the stray listed, the event moved
    expect(plan).toMatchObject({
      left: [
        `kb/a.md: verified[0].by "Ana Lima" isn't an actor okf check accepts, such as human:<id>; fix it by hand.`,
      ],
      movedCount: 1,
    });
  });

  test.each([
    { description: "another name", held: "Bo", quoted: '"Bo"' },
    { description: "null", held: null, quoted: "null" },
  ])(
    "reports displayNames giving $description, and still moves the events",
    ({ held, quoted }) => {
      // Given - displayNames already naming the actor
      const scans = [scan("kb/a.md", [event(NAMED)])];

      // When - planning the move
      const plan = planMove({
        block: { displayNames: { [ACTOR]: held } },
        configSource: CONFIG_SOURCE,
        scans,
      });

      // Then - displayNames kept, the event moved with its own name
      expect(plan).toMatchObject({
        configChanges: {},
        files: [{ filePath: "kb/a.md" }],
        left: [
          `displayNames in ${CONFIG_SOURCE} already gives ${ACTOR} ${quoted}, so "${NAME}" isn't added; its events keep the name they were signed with.`,
        ],
        movedCount: 1,
      });
    }
  );

  test("adds nothing when displayNames already gives the same name", () => {
    // Given - displayNames naming the actor as the event does
    const scans = [scan("kb/a.md", [event(NAMED)])];

    // When - planning the move
    const plan = planMove({
      block: { displayNames: { [ACTOR]: NAME } },
      configSource: CONFIG_SOURCE,
      scans,
    });

    // Then - no config change, nothing left
    expect(plan).toMatchObject({ configChanges: {}, left: [], movedCount: 1 });
  });

  test("reports a displayNames key written with a name", () => {
    // When - planning with an old-form key in displayNames
    const plan = planMove({
      block: { displayNames: { [NAMED]: NAME } },
      configSource: CONFIG_SOURCE,
      scans: [],
    });

    // Then - reported, with the command that removes it
    expect(plan.left).toStrictEqual([
      `displayNames in ${CONFIG_SOURCE} has the key "${NAMED}", written with a name; remove it with okf config displayNames remove --actor "${NAMED}".`,
    ]);
  });

  test("reads displayNames that isn't a mapping as empty", () => {
    // When - planning with displayNames as text
    const plan = planMove({
      block: { displayNames: "none" },
      configSource: CONFIG_SOURCE,
      scans: [scan("kb/a.md", [event(NAMED)])],
    });

    // Then - the name added to a new mapping
    expect(plan.configChanges).toStrictEqual({
      displayNames: { [ACTOR]: NAME },
    });
  });

  test("composes a decomposed actor in the config", () => {
    // Given - verifiedBy written decomposed (NFD)
    const decomposed = "human:josé (José)";

    // When - planning the move
    const plan = planMove({
      block: { verifiedBy: decomposed },
      configSource: CONFIG_SOURCE,
      scans: [],
    });

    // Then - the actor and its name, composed (NFC)
    expect(plan.configChanges).toStrictEqual({
      displayNames: { "human:josé": "José" },
      verifiedBy: "human:josé",
    });
  });
});
