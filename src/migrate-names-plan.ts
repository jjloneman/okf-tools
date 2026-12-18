/*
 * The plan `okf migrate-names` makes across every record and the config:
 * which actors move, the records' new text, the config's changes, and what
 * it leaves for the signer, each with why.
 *
 * - An actor moves only when every name it's written with agrees, across
 *   every record and the config, so no event takes a name its signer didn't
 *   write beside it.
 *
 * - An actor moves in every record and the config, or nowhere: a record
 *   left keeps its actors' names everywhere, so `verifiedBy` still finds
 *   each of their sign-offs as written.
 */

import { normalizeActor, quoteEscaped } from "./actor.ts";
import {
  readDisplayNameEntries,
  setDisplayNameEntry,
} from "./config-command.ts";
import { DISPLAY_NAME_KEY } from "./display-name-rule.ts";
import { isPlainObject } from "./json.ts";
import {
  describeStray,
  keySignOff,
  planRecordMove,
  type RecordScan,
} from "./migrate-names-records.ts";
import { readNamedActor } from "./named-actor.ts";

/** One record's change, as `writeRecords` takes it. */
export type FileChange = {
  /** Its path from the repo root. @example "docs/decisions/a.md" */
  filePath: string;

  /** Its text before. @example `"---\n…"` */
  originalText: string;

  /** Its text after. @example `"---\n…"` */
  text: string;
};

/** What `okf migrate-names` plans to change, and what it leaves. */
export type MovePlan = {
  /**
   * The config's settings to change, by key; empty when none does.
   *
   * @example `{ displayNames: { "human:a": "A" } }`
   */
  configChanges: Readonly<Record<string, unknown>>;

  /**
   * Each record's change, in the order read.
   *
   * @example `[{ filePath: "docs/decisions/a.md", … }]`
   */
  files: FileChange[];

  /**
   * What it leaves for the signer, each a line that says why.
   *
   * @example `["docs/decisions/a.md: verified[1].by \"human:Ana Lima\" …"]`
   */
  left: string[];

  /** How many events it moves. @example 3 */
  movedCount: number;

  /** Whether it changes an actor in `signers`. @example false */
  shouldNoteSigners: boolean;
};

/** An actor's name as the config or one event writes it. */
type Sighting = {
  /** The plain actor, composed. @example "human:ana-lima" */
  actor: string;

  /** The name, composed. @example "Ana Lima" */
  name: string;

  /** Where it's written. @example "docs/decisions/a.md" */
  where: string;
};

/**
 * Plan the move across every record and the config: each actor written with
 * one name moves, and anything else is left, with why.
 */
export function planMove(params: {
  /**
   * The config's settings, as the file holds them.
   *
   * @example `{ verifiedBy: "human:a (A)" }`
   */
  block: Readonly<Record<string, unknown>>;

  /** The file that holds them. @example "okf.config.json" */
  configSource: string;

  /** Every record, as scanned. @example `[scanRecord({ … })]` */
  scans: readonly RecordScan[];
}): MovePlan {
  const { block, configSource, scans } = params;
  const left: string[] = [];
  const sightings = [
    ...readConfigSightings({ block, configSource }),
    ...scans.flatMap(({ events, filePath }) =>
      events.map(({ actor, name }) => ({ actor, name, where: filePath }))
    ),
  ];
  const blocked = new Set<string>();

  for (const [actor, seen] of groupByActor(sightings)) {
    const firstPlaces = new Map<string, string>();

    for (const { name, where } of seen) {
      if (!firstPlaces.has(name)) {
        firstPlaces.set(name, where);
      }
    }

    if (firstPlaces.size > 1) {
      const places = [...firstPlaces].map(
        ([name, where]) => `${quoteEscaped(name)} in ${where}`
      );

      blocked.add(actor);

      left.push(
        `${actor} is written with ${firstPlaces.size} names, ${places.join(", ")}; write one name in each place by hand, then run okf migrate-names again.`
      );
    }
  }

  for (const { events, filePath } of scans) {
    for (const event of events) {
      if (
        event.heldName !== undefined &&
        event.heldName !== event.name &&
        !blocked.has(event.actor)
      ) {
        blocked.add(event.actor);

        left.push(
          `${filePath}: verified[${event.index}] already gives ${event.actor} the ${DISPLAY_NAME_KEY} ${event.heldName === null ? "null" : quoteEscaped(event.heldName)}, not ${quoteEscaped(event.name)}; make them agree by hand, then run okf migrate-names again.`
        );
      }
    }
  }

  for (const { filePath, strays } of scans) {
    for (const { by, index } of strays) {
      left.push(
        `${filePath}: verified[${index}].by ${describeStray(by)}; fix it by hand.`
      );
    }
  }

  const unmoved = new Set(blocked);
  const refused = new Map<string, string>();
  let records = planRecords({ refused, scans, unmoved });

  /*
   * Plan the records again until none leaves an actor that still moves.
   *
   * - A record left keeps its actors' names in every record and the config,
   *   so `okf verify` and `okf status`, which read the actor as written,
   *   find each of its sign-offs under one form.
   */
  while (records.didLeaveActor) {
    records = planRecords({ refused, scans, unmoved });
  }

  left.push(...refused.values());

  const { files, movedCount } = records;
  const config = planConfig({
    block,
    configSource,
    left,
    sightings: sightings.filter(({ actor }) => !unmoved.has(actor)),
    unmoved,
  });

  return { ...config, files, left, movedCount };
}

/** Group sightings by actor, in the order each actor is first seen. */
function groupByActor(sightings: readonly Sighting[]): Map<string, Sighting[]> {
  const byActor = new Map<string, Sighting[]>();

  for (const sighting of sightings) {
    byActor.set(sighting.actor, [
      ...(byActor.get(sighting.actor) ?? []),
      sighting,
    ]);
  }

  return byActor;
}

/**
 * Plan the config's changes: each moved actor's name added to
 * `displayNames`, and `verifiedBy` and each `signers` actor in the old form
 * written plain, unless the actor's names stay in the records.
 */
function planConfig(params: {
  /** The config's settings. @example `{ verifiedBy: "human:a (A)" }` */
  block: Readonly<Record<string, unknown>>;

  /** The file that holds them. @example "okf.config.json" */
  configSource: string;

  /** What's left for the signer, which this adds to. @example `[]` */
  left: string[];

  /** Each actor's name, where it agrees. @example `[{ actor, name, … }]` */
  sightings: readonly Sighting[];

  /** The actors whose names stay. @example `new Set(["human:a"])` */
  unmoved: ReadonlySet<string>;
}): Pick<MovePlan, "configChanges" | "shouldNoteSigners"> {
  const { block, configSource, left, sightings, unmoved } = params;
  const changes: Record<string, unknown> = {};
  let names = block;

  const firstNames = new Map<string, string>();

  for (const { actor, name } of sightings) {
    if (!firstNames.has(actor)) {
      firstNames.set(actor, name);
    }
  }

  for (const [actor, name] of firstNames) {
    const { entries, index } = readDisplayNameEntries({
      block: names,
      key: actor,
    });
    const held = entries[index]?.[1];

    if (index === -1) {
      names = {
        ...names,
        displayNames: Object.fromEntries(
          setDisplayNameEntry({ block: names, key: actor, value: name })
        ),
      };
    } else if (held !== name) {
      left.push(
        `displayNames in ${configSource} already gives ${actor} ${typeof held === "string" ? quoteEscaped(held) : JSON.stringify(held)}, so ${quoteEscaped(name)} isn't added; its events keep the name they were signed with.`
      );
    }
  }

  if (names !== block) {
    changes.displayNames = names.displayNames;
  }

  const { displayNames } = block;

  for (const key of Object.keys(
    isPlainObject(displayNames) ? displayNames : {}
  )) {
    if (readNamedActor(key) !== undefined) {
      left.push(
        `displayNames in ${configSource} has the key ${quoteEscaped(key)}, written with a name; remove it with okf config displayNames remove --actor ${quoteEscaped(key)}.`
      );
    }
  }

  const readPlain = (value: unknown): string | undefined => {
    const named = typeof value === "string" ? readNamedActor(value) : undefined;

    if (named === undefined) {
      return undefined;
    }

    const actor = normalizeActor(named.actor);

    if (unmoved.has(actor)) {
      left.push(
        `${quoteEscaped(String(value))} stays in ${configSource}, since ${actor}'s names stay where they are in the records too.`
      );

      return undefined;
    }

    return actor;
  };

  const verifiedBy = readPlain(block.verifiedBy);

  if (verifiedBy !== undefined) {
    changes.verifiedBy = verifiedBy;
  }

  const { signers } = block;
  const pairs = Object.entries(isPlainObject(signers) ? signers : {}).map(
    ([login, actor]) => ({ actor, login, plain: readPlain(actor) })
  );
  const shouldNoteSigners = pairs.some(({ plain }) => plain !== undefined);

  if (shouldNoteSigners) {
    changes.signers = Object.fromEntries(
      pairs.map(({ actor, login, plain }) => [login, plain ?? actor])
    );
  }

  return { configChanges: changes, shouldNoteSigners };
}

/**
 * Plan each record's move for the actors still moving, once: a record left
 * adds its actors to `unmoved` and its reason to `refused`, and is skipped
 * by every later pass.
 */
function planRecords(params: {
  /**
   * Each record left so far, by path, with its `Left:` line.
   *
   * @example `new Map([["kb/a.md", "kb/a.md: …"]])`
   */
  refused: Map<string, string>;

  /** Every record, as scanned. @example `[scanRecord({ … })]` */
  scans: readonly RecordScan[];

  /** The actors whose names stay. @example `new Set(["human:a"])` */
  unmoved: Set<string>;
}): {
  /** Whether a record left an actor that was moving. @example false */
  didLeaveActor: boolean;
} & Pick<MovePlan, "files" | "movedCount"> {
  const { refused, scans, unmoved } = params;
  const files: FileChange[] = [];
  let didLeaveActor = false;
  let movedCount = 0;

  for (const scan of scans) {
    const { filePath, plainSignOffs, problem, text } = scan;
    const actors = new Set(
      scan.events
        .map(({ actor }) => actor)
        .filter((actor) => !unmoved.has(actor))
    );

    if (actors.size === 0 || refused.has(filePath)) {
      continue;
    }

    const twice = scan.events.find(
      (event) => actors.has(event.actor) && plainSignOffs.has(keySignOff(event))
    );
    const reason =
      problem ??
      (twice === undefined
        ? undefined
        : `it already holds ${twice.actor}'s sign-off at ${twice.at ?? "no time"}, so moving verified[${twice.index}] would make it twice; remove one by hand`);
    const planned =
      reason === undefined
        ? planRecordMove({ actors, scan })
        : { isOk: false as const, reason };

    if (!planned.isOk) {
      actors.forEach((actor) => unmoved.add(actor));
      didLeaveActor = true;

      refused.set(
        filePath,
        `${filePath}: ${planned.reason}; its names stay where they are.`
      );

      continue;
    }

    files.push({ filePath, originalText: text, text: planned.value });
    movedCount += scan.events.filter(({ actor }) => actors.has(actor)).length;
  }

  return { didLeaveActor, files, movedCount };
}

/**
 * Read the names the config writes beside an actor: `verifiedBy`'s, and each
 * `signers` actor's, in the old form.
 */
function readConfigSightings(params: {
  /** The config's settings. @example `{ verifiedBy: "human:a (A)" }` */
  block: Readonly<Record<string, unknown>>;

  /** The file that holds them. @example "okf.config.json" */
  configSource: string;
}): Sighting[] {
  const { block, configSource } = params;
  const { signers, verifiedBy } = block;
  const values = [
    verifiedBy,
    ...(isPlainObject(signers) ? Object.values(signers) : []),
  ];

  return values.flatMap((value) => {
    const named = typeof value === "string" ? readNamedActor(value) : undefined;

    return named === undefined
      ? []
      : [
          {
            actor: normalizeActor(named.actor),
            name: named.name.normalize("NFC"),
            where: configSource,
          },
        ];
  });
}
