/*
 * Reads a record's frontmatter into a summary and works out whether it is
 * verified. Reading accepts any valid YAML; only editing is allowlisted.
 */

import { DateTime } from "luxon";
import { isNode, isScalar, isSeq } from "yaml";

import { normalizeActor } from "../actor.ts";
import { findFenceProblem, splitFrontmatter } from "./fence.ts";
import {
  type ActorReading,
  describeYamlErrors,
  ENTRY_KEYS,
  findLatestIndex,
  findOwnEntry,
  type Frontmatter,
  FRONTMATTER_KEYS,
  isRecordStatus,
  parseFrontmatter,
  readField,
  readNodeEnd,
  resolveAlias,
  toSeconds,
} from "./shared.ts";
import { readTime } from "./timestamps.ts";
import { readTrustTimes } from "./trust-times.ts";
import {
  type RecordStatus,
  type Timestamp,
  TRUST_TIERS,
  type TrustTier,
  type Verification,
  type VerifyRecordParams,
} from "./types.ts";
import {
  isBlank,
  isNullScalar,
  readFilledText,
  readText,
  readTimestamp,
} from "./values.ts";

/**
 * What `readRecordSummary` needs: the record, whose sign-off counts, and how
 * its actor is read.
 */
export type ReadRecordSummaryParams = ActorReading &
  Pick<VerifyRecordParams, "text" | "verifiedBy">;

/**
 * Where a record stands with the human sign-off.
 *
 * - `unverified` has no sign-off from the verifier yet.
 * - `changed` was regenerated after the sign-off, so it needs a fresh one.
 * - `verified` was signed off and left alone since.
 */
export type RecordState = "changed" | "unverified" | "verified";

/** The frontmatter fields the verify flow shows and decides on. */
export type RecordSummary = {
  /**
   * The record's `description`, without its quotes.
   *
   * - `undefined` when it's missing, null or empty, which OKF reads as
   *   absent (§11.2).
   *
   * - Optional, so a summary built before it existed still type-checks;
   *   `readRecordSummary` always sets it.
   *
   * @example "Every export returns a fallback instead of throwing."
   */
  description?: string | undefined;

  /**
   * When the record was last generated, if it says.
   *
   * - `undefined` when `generated` has no `by`, since OKF ignores a family
   *   entry missing its required key (§5.2, §11.2).
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: Timestamp | undefined;

  /**
   * Whether `stale_after` is there, not null or empty (§11.2), but can't be
   * read as a time, which OKF never reads as fresh (§5.5); optional, so a
   * summary built by hand still type-checks.
   *
   * @example false
   */
  isStaleAfterMalformed?: boolean | undefined;

  /**
   * When the record goes stale, from its `stale_after`, if it says.
   *
   * - The record is stale from this instant on, as OKF defines it.
   *
   * - Optional, so a summary built before it existed still type-checks;
   *   `readRecordSummary` always sets it.
   *
   * @example "2027-01-01T00:00:00Z"
   */
  staleAfter?: Timestamp | undefined;

  /**
   * The record's `status`, when it is one OKF defines.
   *
   * - Absent means `stable`, as OKF defines it.
   *
   * @example "draft"
   */
  status: RecordStatus | undefined;

  /**
   * The record's `tags`, in the order it lists them, each once, whatever
   * the list's layout: block, flow, or a flow list wrapped over lines.
   *
   * - A single value is one tag, never split at commas (§11.2).
   *
   * - Empty when it has none, or `tags` is a mapping; an item that isn't a
   *   single value, or is null or empty, is left out.
   *
   * - Optional, so a summary built before it existed still type-checks;
   *   `readRecordSummary` always sets it.
   *
   * @example `["agents", "cli"]`
   */
  tags?: readonly string[] | undefined;

  /**
   * The record's `title`, without its quotes.
   *
   * - `undefined` when it's missing, null or empty, which OKF reads as
   *   absent (§11.2), or only whitespace, so a reader can fall back to the
   *   file name (§4.1); a quoted `"null"` or `!!str null` is the title
   *   `null`.
   *
   * @example "What every export promises"
   */
  title: string | undefined;

  /**
   * The record's `type`.
   *
   * - `undefined` when it's missing, null, empty or only whitespace, as for
   *   `title`, so the record has no `type` (§3.2).
   *
   * @example "Decision"
   */
  type: string | undefined;

  /**
   * Every `verified` event with both a `by` and an `at`, by any actor, in
   * the order the record lists them; OKF ignores an event without both.
   *
   * - Optional, so a summary built before it existed still type-checks;
   *   `readRecordSummary` always sets it.
   *
   * @example `[{ at: "2026-10-02T13:30:00Z", by: "human:jjloneman" }]`
   */
  verifications?: readonly Verification[] | undefined;

  /**
   * When `verifiedBy` last signed the record off, if they did.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  verifiedAt: Timestamp | undefined;

  /**
   * The record's `status` as written, whether or not OKF defines it.
   *
   * - `undefined` means the record has no `status`, an empty or null one, or
   *   one that isn't a single value, so it tells an absent status from one
   *   OKF doesn't define.
   *
   * @example "wip"
   */
  writtenStatus: string | undefined;
};

/** The timestamps the state is judged by, out of a `RecordSummary`. */
export type RecordTimes = Pick<RecordSummary, "generatedAt" | "verifiedAt">;

/** What the trust tier is judged by, out of a `RecordSummary`. */
export type TrustTimes = Pick<RecordSummary, "generatedAt" | "verifications">;

/** The actor scheme that alone earns the `human-reviewed` tier. */
const HUMAN_SCHEME = "human:";

/**
 * Check that a record's frontmatter is valid YAML, in a block whose fences
 * can be found, so it can be read and edited safely.
 *
 * - A block that is almost right, such as one with no closing `---` line,
 *   is a problem too, so it's never taken for no frontmatter at all.
 *
 * @returns why it isn't, or `undefined` when it is or there's no frontmatter.
 */
export function findFrontmatterProblem(text: string): string | undefined {
  const block = splitFrontmatter(text);

  return block === undefined
    ? findFenceProblem(text)
    : describeYamlErrors(parseFrontmatter(block.text));
}

/**
 * Judge whether a record still needs a human sign-off.
 *
 * - `changed` means it was generated after `verifiedBy` last signed it off, or
 *   that the sign-off's timestamp can't be read.
 *
 * - `verified` means it was signed off and not touched since, or that the
 *   generation time can't be read, since no sign-off could ever follow it.
 *
 * - Times are compared to the millisecond, as OKF v0.3 compares them; a
 *   sign-off made in the same second as a later `generated.at` is written
 *   with milliseconds, so it isn't judged older.
 *
 * - It never reads the clock: a `generated.at` or `verified.at` ahead of it
 *   is judged like any other. A listing refuses the first with
 *   `isGeneratedAhead`, and treats the second as `changed` with
 *   `isVerifiedAhead`.
 */
export function getRecordState(summary: RecordTimes): RecordState {
  const { generatedAt, verifiedAt } = summary;

  if (verifiedAt === undefined) {
    return "unverified";
  }

  return isAtOrAfterGeneration({ at: verifiedAt, generatedAt })
    ? "verified"
    : "changed";
}

/**
 * Calculate a record's trust tier as OKF v0.3 does, from every current
 * `verified` event, by any actor, history included (§5.3).
 *
 * - An event is current as `isCurrentVerification` says: at or after
 *   `generated.at`, to the millisecond, or with a missing or unreadable
 *   `generated.at`.
 *
 * - It never reads the clock, as §5.3 doesn't: an event dated ahead of it
 *   counts, and `okf check`'s `T004` warns about it.
 *
 * - Only a `human:<id>` actor earns `human-reviewed`; any other, `team:`
 *   included, earns `machine-confirmed`.
 */
export function getTrustTier(summary: TrustTimes): TrustTier {
  const { generatedAt, verifications = [] } = summary;
  const current = verifications.filter(({ at }) =>
    isCurrentVerification({ at, generatedAt })
  );

  if (current.length === 0) {
    return TRUST_TIERS.unverified;
  }

  return current.some(({ by }) => isHumanActor(by))
    ? TRUST_TIERS.humanReviewed
    : TRUST_TIERS.machineConfirmed;
}

/**
 * Whether a `verified` event is current, as OKF v0.3 counts one (§5.3): at
 * or after `generated.at`, to the millisecond.
 *
 * - A missing or unreadable `generated.at` can't be compared, so any
 *   readable sign-off is current, as `getRecordState` has it.
 *
 * - It never reads the clock; `isStandingSignOff` is okf-tools' own rule,
 *   which does.
 */
export function isCurrentVerification(params: {
  /**
   * When the event says it signed the record off.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: Timestamp;

  /**
   * When the record was last generated, if it says.
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: Timestamp | undefined;
}): boolean {
  return isAtOrAfterGeneration(params);
}

/**
 * Whether a record's `generated.at` is later than now, to the second, as a
 * wrong time zone writes it.
 *
 * - Such a record is refused when it's listed, since any sign-off made now
 *   would be older than it, and one made later would hide a regeneration.
 */
export function isGeneratedAhead(summary: RecordTimes): boolean {
  return isAhead(summary.generatedAt);
}

/**
 * Whether a sign-off still holds a record `stable`, so `draft` would be
 * flagged: current, or dated ahead of the clock, which `okf check`'s `T004`
 * flags instead.
 *
 * - It reads the clock, as `isStandingSignOff` does.
 */
export function isHeldSignOff(params: {
  /**
   * When the event says it signed the record off.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: Timestamp;

  /**
   * When the record was last generated, if it says.
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: Timestamp | undefined;
}): boolean {
  return isAhead(params.at) || isAtOrAfterGeneration(params);
}

/**
 * Whether a record is past its `stale_after`: stale from that instant on, as
 * OKF defines it.
 *
 * - It reads the clock, unlike `getRecordState`.
 *
 * - It compares to the millisecond, not the second, so a record is never
 *   stale before the instant it names.
 *
 * - A `stale_after` that's there but can't be read as a time is stale, since
 *   OKF never reads one as fresh (§5.5).
 */
export function isStale(
  summary: Pick<RecordSummary, "isStaleAfterMalformed" | "staleAfter">
): boolean {
  if (summary.isStaleAfterMalformed === true) {
    return true;
  }

  if (summary.staleAfter === undefined) {
    return false;
  }

  const time = readTime(summary.staleAfter);

  return !time.isValid || DateTime.utc().toMillis() >= time.toMillis();
}

/**
 * Whether a sign-off counts for okf-tools' own checks: current as OKF v0.3
 * counts one, and not ahead of the clock.
 *
 * - `okf check`'s `T002`, `T005`, `T006` and `T007` judge by it, so an event
 *   dated ahead of the clock, which `T004` warns about, can't keep them
 *   quiet through every later re-stamp.
 *
 * - It reads the clock, as a listing does when it treats such a sign-off as
 *   `changed`.
 */
export function isStandingSignOff(params: {
  /**
   * When the event says it signed the record off.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  at: Timestamp;

  /**
   * When the record was last generated, if it says.
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: Timestamp | undefined;
}): boolean {
  return !isAhead(params.at) && isAtOrAfterGeneration(params);
}

/**
 * Whether the signer's latest `verified.at` is later than now, to the second,
 * as a wrong time zone writes it.
 *
 * - A listing treats such a record as `changed`, since a sign-off still to
 *   come would hide every regeneration until the clock passed it; signing it
 *   again renews that entry with a real time.
 */
export function isVerifiedAhead(summary: RecordTimes): boolean {
  return isAhead(summary.verifiedAt);
}

/**
 * Keep each actor's latest event, in the order each actor first appears:
 * the one whose `at` is latest once read, as `findLatestIndex` picks it.
 *
 * - A check that reports each actor once reads its events through it, after
 *   picking the ones it counts, since an actor's earlier events stay as
 *   history beside its latest.
 */
export function readLatestByActor<T extends Verification>(
  verifications: readonly T[]
): T[] {
  const byActor = new Map<string, T[]>();

  for (const event of verifications) {
    const actor = normalizeActor(event.by);

    byActor.set(actor, [...(byActor.get(actor) ?? []), event]);
  }

  return [...byActor.values()].flatMap((events) => {
    const latestIndex = findLatestIndex(events.map(({ at }) => at));

    return events.filter((_event, index) => index === latestIndex);
  });
}

/**
 * Read the fields the verify flow shows and decides on.
 *
 * - Reads every layout YAML allows, aliases included, unlike the edits.
 *
 * - Reads what it can of frontmatter that isn't valid YAML;
 *   `findFrontmatterProblem` tells such a record apart.
 *
 * @returns the summary, or `undefined` when the text has no frontmatter block.
 */
export function readRecordSummary(
  params: ReadRecordSummaryParams
): RecordSummary | undefined {
  const { readActor, text, verifiedBy } = params;
  const block = splitFrontmatter(text);

  if (block === undefined) {
    return undefined;
  }

  const doc = parseFrontmatter(block.text);
  const { contents } = doc;
  const ownEntry = findOwnEntry({ doc, readActor, verifiedBy });
  const { generatedAt, verifications } = readTrustTimes(doc);

  const status = readText(
    readField({ doc, key: FRONTMATTER_KEYS.status, map: contents })
  );
  const staleAfterNode = readField({
    doc,
    key: FRONTMATTER_KEYS.staleAfter,
    map: contents,
  });
  const staleAfter = readTimestamp(staleAfterNode);

  return {
    description: readText(
      readField({ doc, key: FRONTMATTER_KEYS.description, map: contents })
    ),
    generatedAt,
    isStaleAfterMalformed:
      !isBlank(staleAfterNode) &&
      (staleAfter === undefined || !readTime(staleAfter).isValid),
    staleAfter,
    status: status !== undefined && isRecordStatus(status) ? status : undefined,
    tags: readTags({
      doc,
      node: readField({ doc, key: FRONTMATTER_KEYS.tags, map: contents }),
    }),
    title: readFilledText(
      readField({ doc, key: FRONTMATTER_KEYS.title, map: contents })
    ),
    type: readFilledText(
      readField({ doc, key: FRONTMATTER_KEYS.type, map: contents })
    ),
    verifications,
    verifiedAt: readTimestamp(
      readField({ doc, key: ENTRY_KEYS.at, map: ownEntry })
    ),
    writtenStatus: status,
  };
}

/**
 * Read a record's `status` as it is written, even one OKF doesn't define.
 *
 * - `readRecordSummary` leaves such a status out, so a hint reads it here
 *   rather than claim the record has none.
 *
 * - A list or a mapping is returned as it is written, since it's there all
 *   the same.
 *
 * @returns the status, or `undefined` when it's missing, null or empty.
 */
export function readStatusText(text: string): string | undefined {
  const block = splitFrontmatter(text);

  if (block === undefined) {
    return undefined;
  }

  const doc = parseFrontmatter(block.text);
  const node = readField({
    doc,
    key: FRONTMATTER_KEYS.status,
    map: doc.contents,
  });

  if (!isNode(node) || (isScalar(node) && isNullScalar(node))) {
    return undefined;
  }

  return isScalar(node)
    ? readText(node)
    : block.text.slice(node.range?.[0], readNodeEnd(node));
}

/** Whether a readable timestamp is later than now, to the second. */
function isAhead(timestamp: Timestamp | undefined): boolean {
  if (timestamp === undefined) {
    return false;
  }

  const time = readTime(timestamp);

  return time.isValid && toSeconds(time) > toSeconds(DateTime.utc());
}

/**
 * Whether a sign-off at `at` still holds against the generation time.
 *
 * - A missing or unreadable generation time can't be compared, and treating
 *   it as later would ask for a sign-off no sign-off could satisfy.
 *
 * - An unreadable sign-off time doesn't hold, so it's signed again.
 *
 * - Times are compared to the millisecond (§5.3).
 */
function isAtOrAfterGeneration(params: {
  /** The sign-off time to judge. @example "2026-11-25T21:24:51Z" */
  at: Timestamp;

  /**
   * The record's `generated.at`, if it has one.
   *
   * @example "2026-11-25T20:00:00Z"
   */
  generatedAt: Timestamp | undefined;
}): boolean {
  const { at, generatedAt } = params;
  const generatedTime =
    generatedAt === undefined ? undefined : readTime(generatedAt);

  if (generatedTime?.isValid !== true) {
    return true;
  }

  const time = readTime(at);

  return time.isValid && generatedTime.toMillis() <= time.toMillis();
}

/** Whether an actor is a person: `human:` with an id after it. */
function isHumanActor(by: string): boolean {
  return by.startsWith(HUMAN_SCHEME) && by.length > HUMAN_SCHEME.length;
}

/**
 * Read `tags`: each item of a list a single value, null and empty ones left
 * out, each once, in the order listed; a single value is one tag, never split
 * at commas (§11.2); anything else is none.
 */
function readTags(params: {
  /**
   * The parsed frontmatter, which aliases resolve in.
   *
   * @example `parseFrontmatter("tags: [a]\n")`
   */
  doc: Frontmatter;

  /** The `tags` value as parsed. @example doc.get("tags", true) */
  node: unknown;
}): string[] {
  const { doc, node } = params;

  const items: unknown[] = isSeq(node) ? node.items : [node];
  const tags = items
    .map((item) => readText(resolveAlias({ doc, node: item })))
    .filter((tag) => tag !== undefined);

  return [...new Set(tags)];
}
