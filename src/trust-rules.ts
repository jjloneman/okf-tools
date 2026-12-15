/*
 * The trust rules `okf check` runs beside the spec rules: whether a record's
 * sign-off still means what it says, which no general OKF checker judges.
 *
 * - Their codes start with `T`, a range upstream's `validate.py` doesn't
 *   use, and don't name a severity, since `okf.drafts` sets the draft
 *   rule's.
 *
 * - A sign-off is current as OKF v0.3 counts one: at or after the record's
 *   last change, and not ahead of the clock. `readChangedAt` alone says what
 *   the last change is, so a later spec that moves it to a new key changes
 *   one function.
 */

import type { CheckRule, RuleHit } from "./check-engine.ts";
import type { FindingSource } from "./check-report.ts";
import type { DraftPolicy } from "./config.ts";
import type { DraftChange } from "./draft-facts.ts";

import { isSameActor } from "./actor.ts";
import {
  type CheckedFile,
  readCheckedFile,
  readNodeLine,
} from "./check-file.ts";
import { nameSources, readCitedSources } from "./cited-sources.ts";
import { isFootnoteFollow } from "./footnote-follow.ts";
import {
  isGeneratedAhead,
  isHeldSignOff,
  isStandingSignOff,
  isVerifiedAhead,
  readLatestByActor,
} from "./frontmatter/read.ts";
import { findLatestIndex, FRONTMATTER_KEYS } from "./frontmatter/shared.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import { readTimestamp } from "./frontmatter/values.ts";
import { findBodyStart } from "./markdown.ts";
import { readGeneratedAt } from "./spec-checks.ts";
import {
  type ParsedFile,
  readEvents,
  readParsed,
  withConcept,
} from "./spec-readers.ts";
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
   * Its `at` node, for the line a finding is on.
   *
   * @example `parsed.read(event, "at")`
   */
  node: unknown;
};

/** What changed in a draft's text, as a clause, with the sources it names. */
type TextChange = {
  /**
   * What the branch changed, or nothing without a base copy.
   *
   * @example "text"
   */
  change: DraftChange | undefined;

  /**
   * The clause, opening with `; `, or empty without a base copy.
   *
   * @example "; its text changed since the base branch"
   */
  clause: string;

  /**
   * The cited sources the clause names, each file once.
   *
   * @example `[{ path: "src/check.ts", resource: "../../src/check.ts" }]`
   */
  sources: FindingSource[];
};

/** The severity the draft rule takes under each `okf.drafts` policy. */
const DRAFT_SEVERITIES = {
  block: "error",
  warn: "warning",
} as const;

/**
 * Build the trust rules, the draft rule's severity set by `okf.drafts`:
 * none under `allow`, a warning under `warn`, an error under `block`, and a
 * notice when unset.
 */
export function buildTrustRules(drafts: DraftPolicy | undefined): CheckRule[] {
  return [
    ...(drafts === "allow"
      ? []
      : [
          {
            checkFile: checkDraft,
            code: "T001",
            name: "draft",
            severity: drafts === undefined ? "info" : DRAFT_SEVERITIES[drafts],
          } satisfies CheckRule,
        ]),
    {
      checkFile: checkVerifiedDraft,
      code: "T002",
      name: "verified-draft",
      severity: "warning",
    },
    {
      checkFile: checkGeneratedAhead,
      code: "T003",
      name: "generated-ahead",
      severity: "warning",
    },
    {
      checkFile: checkVerifiedAhead,
      code: "T004",
      name: "verified-ahead",
      severity: "warning",
    },
    {
      checkFile: checkSelfVerified,
      code: "T005",
      name: "self-verified",
      severity: "warning",
    },
    {
      checkFile: checkUnstampedChange,
      code: "T006",
      name: "unstamped-change",
      severity: "error",
    },
  ];
}

/** Say whether one of some events is the given one, by the same actor. */
export function holdsEvent(params: {
  /** The event to look for. @example `{ at: "2026-10-02T13:30:00Z", … }` */
  event: TrustEvent;

  /** The events to look in. @example `[{ at: "2026-10-02T13:30:00Z", … }]` */
  events: readonly TrustEvent[];
}): boolean {
  const { event, events } = params;

  return events.some(
    ({ at, by }) =>
      at === event.at && isSameActor({ actor: by, other: event.by })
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
 * Read the `verified` events a base copy of a record holds, read at the
 * record's path, or none when it doesn't parse.
 */
export function readBaseEvents(params: {
  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The base copy's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): TrustEvent[] {
  const base = readBase(params);

  return base === undefined ? [] : readEvents(base).flatMap(readTrustEvent);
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
  const generatedAt = readTimestamp(readChangedAt(parsed));

  return readLatestByActor(
    readEvents(parsed)
      .flatMap(readTrustEvent)
      .filter(({ at }) => isStandingSignOff({ at, generatedAt }))
  );
}

/**
 * Note a record that's still a draft, and why it needs signing off again
 * when it was signed off before.
 *
 * - A draft whose every sign-off is older than `generated.at` names the
 *   latest one, and says whether its text changed since the base branch or
 *   only its frontmatter differs, so it says what `I204` would and more,
 *   and `I204` skips drafts.
 *
 * - When only its frontmatter differs, it names the cited sources the
 *   branch changed, since a re-stamp with no text change usually follows
 *   one.
 *
 * - It quotes the reason a re-stamp wrote as `x-okf-restamp-reason`, such
 *   as the merge driver's, whatever else it says, since it's the one
 *   account of why a re-stamp no source explains was made.
 *
 * - Without a base copy, such as a record the branch didn't change, it
 *   can't say which, so it names the sign-off alone.
 */
function checkDraft(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const node = parsed.get("status");

    if (readTimestamp(node) !== "draft") {
      return [];
    }

    // Only times that can be read count, as `T002` reads them, so the two
    // never disagree about a sign-off; `W101` reports the rest.
    const generatedAt = readTimestamp(readChangedAt(parsed));
    const events = readEvents(parsed)
      .flatMap(readTrustEvent)
      .filter(({ at }) => readTime(at).isValid);
    const last = events[findLatestIndex(events.map(({ at }) => at))];

    // A sign-off ahead of the clock isn't current either, but for another
    // reason, which `T004` names.
    const isOutdated =
      generatedAt !== undefined &&
      readTime(generatedAt).isValid &&
      events.every(({ at }) => !isHeldSignOff({ at, generatedAt }));

    if (last === undefined || !isOutdated) {
      return [
        {
          line: readNodeLine({ file, node }),
          message:
            "the record's status is draft, so it doesn't count as signed off; okf verify signs it off",
        },
      ];
    }

    const { change, clause, sources } = describeTextChange(parsed);
    const changedBy = readChangedBy(parsed);
    const reason = readTimestamp(parsed.get(FRONTMATTER_KEYS.restampReason));
    const reasonClause =
      reason === undefined ? "" : `; it was re-stamped because "${reason}"`;

    return [
      {
        draft: {
          ...(change === undefined ? {} : { change }),
          changedAt: generatedAt,
          ...(changedBy === undefined ? {} : { changedBy }),
          ...(reason === undefined ? {} : { reason }),
          signedOffAt: last.at,
          signedOffBy: last.by,
        },
        line: readNodeLine({ file, node }),
        message: `the record was marked as changed at ${generatedAt}, after ${last.by}'s sign-off at ${last.at}, so that sign-off no longer covers the record (§5.3) and its status is back to draft${clause}${reasonClause}; okf verify signs it off again`,
        ...(sources.length === 0 ? {} : { sources }),
      },
    ];
  });
}

/** Warn about a `generated.at` later than now, as a wrong time zone writes. */
function checkGeneratedAhead(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const node = readChangedAt(parsed);
    const generatedAt = readTimestamp(node);

    return isGeneratedAhead({ generatedAt, verifiedAt: undefined })
      ? [
          {
            line: readNodeLine({ file, node }),
            message: `generated.at ${String(generatedAt)} is later than now, so no sign-off made before then can be current; write the time it was generated, in UTC`,
          },
        ]
      : [];
  });
}

/**
 * Warn about a current sign-off by the actor that last generated the record,
 * which signs off its own work.
 */
function checkSelfVerified(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const generatedBy = readChangedBy(parsed);

    return readCurrentEvents(parsed)
      .filter(
        ({ by }) =>
          generatedBy !== undefined &&
          isSameActor({ actor: by, other: generatedBy })
      )
      .map(({ by, node }) => ({
        line: readNodeLine({ file, node }),
        message: `${by} both generated the record and signed it off, so no one else has checked it`,
      }));
  });
}

/**
 * Fail a record whose body changed since the base while a sign-off the base
 * already held is still current, so it looks as if it covers the change.
 *
 * - The base copy is the one `record-bases.ts` chose, so a record moved or
 *   swapped is judged against the base record its sign-off came from,
 *   wherever that was.
 *
 * - A trivial edit, formatting, whitespace or link repair, isn't a change,
 *   since OKF v0.3 §5.2 keeps `generated.at` for one, by `isTrivialEdit`.
 *
 * - A footnote that only follows its source to where `T007` and `T008` say
 *   the same code is now is link repair too, by `footnote-follow.ts`.
 *
 * - A sign-off made on the branch came after the change, so it covers it.
 *
 * - Whether `generated.at` changed doesn't matter, only whether the old
 *   sign-off still counts: a re-stamp to a time before it, or a removed or
 *   unreadable one, leaves it current.
 *
 * - Line endings read as LF, so a checkout that writes CRLF doesn't read as
 *   a change.
 */
function checkUnstampedChange(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const { baseText } = file;

    if (
      baseText === undefined ||
      isSameBody({ base: baseText, text: file.text }) ||
      isFollowingSources({ baseText, parsed })
    ) {
      return [];
    }

    const baseEvents = readBaseEvents({ file, text: baseText });

    return readCurrentEvents(parsed)
      .filter((event) => holdsEvent({ event, events: baseEvents }))
      .map(({ at, by }) => ({
        line: readNodeLine({ file, node: readChangedAt(parsed) }),
        message: `the body changed since the base branch beyond formatting, whitespace and link repair, but ${by}'s sign-off at ${at}, from before the change, still counts; re-stamp generated with okf touch, and sign it off again`,
      }));
  });
}

/** Warn about a `verified` event later than now. */
function checkVerifiedAhead(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) =>
    readEvents(parsed)
      .flatMap(readTrustEvent)
      .filter(({ at }) =>
        isVerifiedAhead({ generatedAt: undefined, verifiedAt: at })
      )
      .map(({ at, by, node }) => ({
        line: readNodeLine({ file, node }),
        message: `${by}'s sign-off at ${at} is later than now, so it would hide every change made before then; sign the record off again`,
      }))
  );
}

/** Warn about a draft that a current sign-off says is settled. */
function checkVerifiedDraft(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) => {
    const node = parsed.get("status");
    const [event] = readCurrentEvents(parsed);

    return readTimestamp(node) === "draft" && event !== undefined
      ? [
          {
            line: readNodeLine({ file, node }),
            message: `status is draft, but ${event.by}'s sign-off at ${event.at} is current; okf verify sets it stable, or re-stamp generated with okf touch if it changed`,
          },
        ]
      : [];
  });
}

/**
 * Say whether a record's text changed since the base branch, or only its
 * frontmatter differs, as a clause; nothing without a base copy.
 *
 * - When only its frontmatter differs, it names the cited sources the
 *   branch changed, as the likely reason for the re-stamp, without saying
 *   they caused it, since a re-stamp's commit doesn't say why it was made.
 *
 * - Every change on the branch counts, even one a sign-off made on the
 *   branch already saw, since a committer time can't place a commit before
 *   a sign-off: a merged branch keeps its own, and a rebase resets them.
 *
 * - Each file is named once, by its first `resource`, and returned with
 *   the clause, so the sign-off comment can link each one to its diff.
 */
function describeTextChange(parsed: ParsedFile): TextChange {
  const { file } = parsed;
  const { baseText } = file;

  if (baseText === undefined) {
    return { change: undefined, clause: "", sources: [] };
  }

  if (readBody(baseText) !== readBody(file.text)) {
    return {
      change: "text",
      clause: "; its text changed since the base branch",
      sources: [],
    };
  }

  const cited = readCitedSources(parsed).filter(({ path }) =>
    file.readChanges(path).some(file.isOnBranch)
  );
  const sources = cited
    .filter(
      ({ path }, index) =>
        cited.findIndex((source) => source.path === path) === index
    )
    .map(({ path, resource }) => ({ path, resource }));
  const same = "; its text is the same as on the base branch, and";

  if (sources.length === 0) {
    return {
      change: "frontmatter",
      clause: `${same} only its frontmatter differs`,
      sources,
    };
  }

  const named = nameSources(sources.map(({ resource }) => resource));
  const pronoun = sources.length === 1 ? "it" : "them";

  return {
    change: "sources",
    clause: `${same} ${named} changed on this branch, so check the record still holds against ${pronoun}`,
    sources,
  };
}

/**
 * Say whether a record's body differs from its base copy's only by trivial
 * edits and by footnotes that follow their sources; never when git couldn't
 * say where the sources' code went.
 */
function isFollowingSources(params: {
  /** The base copy's text. @example `"---\ntype: Decision\n---\n"` */
  baseText: string;

  /** The record. @example `readParsed(file)` */
  parsed: ParsedFile;
}): boolean {
  const { baseText, parsed } = params;
  const { file } = parsed;
  const base = readBase({ file, text: baseText });
  const commits = file.readUnseenCommits(file.filePath);

  return (
    base !== undefined &&
    commits !== undefined &&
    isFootnoteFollow({
      after: { body: readBody(file.text), parsed },
      before: { body: readBody(baseText), parsed: base },
      commits,
    })
  );
}

/** Read a base copy of a record where it was, or `undefined` when broken. */
function readBase(params: {
  /** The record. @example `readCheckedFile({ … })` */
  file: CheckedFile;

  /** The base copy's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): ParsedFile | undefined {
  const { file, text } = params;

  return readParsed(
    readCheckedFile({
      bundleDir: file.bundleDir,
      doesExist: file.doesExist,
      filePath: file.basePath,
      text,
    })
  );
}

/** Read who last changed a record, `generated.by`, as text. */
function readChangedBy(parsed: ParsedFile): string | undefined {
  return readTimestamp(parsed.read(parsed.get("generated"), "by"));
}

/** Read an event's `by` and `at` as text, or nothing when either is blank. */
function readTrustEvent(event: {
  /**
   * The event's `at` node, a scalar when it holds a value.
   *
   * @example `new Scalar("2026-09-01T00:00:00Z")`
   */
  at: unknown;

  /**
   * The event's `by` node, a scalar when it holds a value.
   *
   * @example `new Scalar("human:jjloneman")`
   */
  by: unknown;
}): TrustEvent[] {
  const at = readTimestamp(event.at);
  const by = readTimestamp(event.by);

  return at === undefined || by === undefined
    ? []
    : [{ at, by, node: event.at }];
}
