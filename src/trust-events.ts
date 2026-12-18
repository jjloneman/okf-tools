/*
 * The reads the trust rules share with the modules beside them: a record's
 * sign-offs, its last change time, its body, and its base copy.
 *
 * - They're apart from `trust-rules.ts`, which builds the rules, so a module
 *   a rule calls, such as `unstamped-change.ts`, reads a record as the rules
 *   do without importing them back.
 *
 * - A sign-off is current as OKF v0.3 counts one: at or after the record's
 *   last change, and not ahead of the clock. `readChangedAt` alone says what
 *   the last change is, so a later spec that moves it to a new key changes
 *   one function.
 *
 * - A sign-off is paired with another copy's by its plain actor, so one
 *   `okf migrate-names` moved from `<scheme>:<id> (<name>)` is still the
 *   sign-off it was (see `named-actor.ts`).
 */

import { type CheckedFile, readCheckedFile } from "./check-file.ts";
import { DISPLAY_NAME_KEY, readDisplayName } from "./display-name-rule.ts";
import { isStandingSignOff, readLatestByActor } from "./frontmatter/read.ts";
import { readTimestamp } from "./frontmatter/values.ts";
import { findBodyStart } from "./markdown.ts";
import { readPlainActor } from "./named-actor.ts";
import { readGeneratedAt } from "./spec-checks.ts";
import { type ParsedFile, readEvents, readParsed } from "./spec-readers.ts";
import { isTrivialEdit } from "./trivial-edit.ts";

/** A `verified` event with a `by` and an `at` that can be read as text. */
export type TrustEvent = {
  /**
   * When it says it signed the record off.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: string;

  /**
   * Who signed it off.
   *
   * @example "human:jjloneman"
   */
  by: string;

  /**
   * The display name it holds beside `by`, as `readDisplayName` reads one;
   * absent when it holds none.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName?: string;

  /**
   * Its `at` node, for the line a finding is on.
   *
   * @example `parsed.read(event, "at")`
   */
  node: unknown;
};

/**
 * Say whether one of some events is the given one: the same `at`, by the
 * same plain actor (see `readPlainActor`).
 */
export function holdsEvent(params: {
  /** The event to look for. @example `{ at: "2026-10-02T13:30:00Z", … }` */
  event: TrustEvent;

  /** The events to look in. @example `[{ at: "2026-10-02T13:30:00Z", … }]` */
  events: readonly TrustEvent[];
}): boolean {
  const { event, events } = params;
  const actor = readPlainActor(event.by);

  return events.some(
    ({ at, by }) => at === event.at && readPlainActor(by) === actor
  );
}

/** Say whether a record's body is its base copy's, trivial edits aside. */
export function isSameBody(params: {
  /** The base copy's text. @example `"---\ntype: Decision\n---\n\nA.\n"` */
  base: string;

  /** The record's text. @example `"---\ntype: Decision\n---\n\nA.\n"` */
  text: string;
}): boolean {
  return isTrivialEdit({
    after: readBody(params.text),
    before: readBody(params.base),
  });
}

/**
 * List a record's current sign-offs that its base copy held, as `T006`
 * judges it by, since each was made before whatever changed on the branch.
 *
 * - Each signer's latest is read by plain actor, so a sign-off made on the
 *   branch outranks the same signer's older one in the old form.
 */
export function listHeldSignOffs(params: {
  /** Its base copy. @example `readBaseFile(file)` */
  base: CheckedFile;

  /** The record. @example `readParsed(file)` */
  parsed: ParsedFile;
}): TrustEvent[] {
  const events = readHeldEvents(params.base);

  return readLatestByActor(
    readStandingEvents(params.parsed).map((event) => ({
      at: event.at,
      by: readPlainActor(event.by),
      event,
    }))
  )
    .map(({ event }) => event)
    .filter((event) => holdsEvent({ event, events }));
}

/**
 * Read a record's base copy as a file of its own, at the path and in the
 * bundle it had on the base, or `undefined` when it has none.
 */
export function readBaseFile(file: CheckedFile): CheckedFile | undefined {
  const { baseBundleDir, basePath, baseText, doesExist } = file;

  return baseText === undefined
    ? undefined
    : readCheckedFile({
        bundleDir: baseBundleDir,
        doesExist,
        filePath: basePath,
        text: baseText,
      });
}

/** Read a body, everything after the frontmatter, with LF line breaks. */
export function readBody(text: string): string {
  return text.slice(findBodyStart(text)).replaceAll("\r\n", "\n");
}

/**
 * Read a record's last change time, `generated.at`, as its node.
 *
 * - A `generated` with no `by` is ignored, as OKF ignores a family entry
 *   missing its required key (§5.2, §11.2), so its `at` judges no sign-off.
 */
export function readChangedAt(parsed: ParsedFile): unknown {
  return readGeneratedAt(parsed)[0]?.node;
}

/**
 * Read each actor's latest `verified` event among those that count for
 * okf-tools' checks, in the order each actor first appears.
 *
 * - An event counts as `isStandingSignOff` says: current as OKF v0.3 counts
 *   one, and not ahead of the clock, which `T004` reports instead.
 *
 * - Every event is read, history included, so an actor whose latest event
 *   is ahead of the clock still counts by an earlier one that's current.
 */
export function readCurrentEvents(parsed: ParsedFile): TrustEvent[] {
  return readLatestByActor(readStandingEvents(parsed));
}

/**
 * Read every `verified` event a file holds, history included, or none when
 * its frontmatter doesn't parse.
 */
export function readHeldEvents(file: CheckedFile): TrustEvent[] {
  const parsed = readParsed(file);

  return parsed === undefined ? [] : readTrustEvents(parsed);
}

/** Read each `verified` event whose `by` and `at` can both be read as text. */
export function readTrustEvents(parsed: ParsedFile): TrustEvent[] {
  return readEvents(parsed).flatMap((event) => {
    const at = readTimestamp(event.at);
    const by = readTimestamp(event.by);
    const displayName = readDisplayName(
      readTimestamp(parsed.read(event.node, DISPLAY_NAME_KEY))
    );

    if (at === undefined || by === undefined) {
      return [];
    }

    return [
      {
        at,
        by,
        ...(displayName === undefined ? {} : { displayName }),
        node: event.at,
      },
    ];
  });
}

/**
 * Read every `verified` event that counts for okf-tools' checks, history
 * included, as `isStandingSignOff` says.
 */
function readStandingEvents(parsed: ParsedFile): TrustEvent[] {
  const generatedAt = readTimestamp(readChangedAt(parsed));

  return readTrustEvents(parsed).filter(({ at }) =>
    isStandingSignOff({ at, generatedAt })
  );
}
