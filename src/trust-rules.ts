/*
 * The trust rules `okf check` runs beside the spec rules: whether a record's
 * sign-off still means what it says, which no general OKF checker judges.
 *
 * - Their codes start with `T`, a range upstream's `validate.py` doesn't
 *   use, and don't name a severity, since `okf.drafts` sets the draft
 *   rule's.
 *
 * - `T006` is in `unstamped-change.ts`, and what the rules read of a record,
 *   such as which sign-offs are current, is in `trust-events.ts`.
 */

import type { CheckRule, RuleHit } from "./check-engine.ts";
import type { FindingSource } from "./check-report.ts";
import type { DraftPolicy } from "./config.ts";
import type { DraftChange } from "./draft-facts.ts";

import { isSameActor } from "./actor.ts";
import { type CheckedFile, readNodeLine } from "./check-file.ts";
import { nameSources, readCitedSources } from "./cited-sources.ts";
import {
  isGeneratedAhead,
  isHeldSignOff,
  isVerifiedAhead,
} from "./frontmatter/read.ts";
import { findLatestIndex, FRONTMATTER_KEYS } from "./frontmatter/shared.ts";
import { readTime } from "./frontmatter/timestamps.ts";
import { readTimestamp } from "./frontmatter/values.ts";
import { type ParsedFile, withConcept } from "./spec-readers.ts";
import {
  readBaseFile,
  readBody,
  readChangedAt,
  readCurrentEvents,
  readTrustEvents,
} from "./trust-events.ts";
import {
  checkUnstampedChange,
  listChangedFields,
  nameKeys,
} from "./unstamped-change.ts";

/** What changed in a draft's text, as a clause, with the sources it names. */
type TextChange = {
  /**
   * What the branch changed, or nothing without a base copy.
   *
   * @example "text"
   */
  change: DraftChange | undefined;

  /**
   * The frontmatter keys that changed, or `undefined` when they can't be
   * compared one by one.
   *
   * @example `["description"]`
   */
  changedKeys: string[] | undefined;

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

/**
 * Note a record that's still a draft, and why it needs signing off again
 * when it was signed off before.
 *
 * - A draft whose every sign-off is older than `generated.at` names the
 *   latest one, and says whether its text changed since the base branch,
 *   which frontmatter keys did, or that only its stamps differ, so it says
 *   what `I204` would and more, and `I204` skips drafts.
 *
 * - When its text didn't change, it names the cited sources the branch
 *   changed too, since a re-stamp with no other change usually follows one.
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
    const events = readTrustEvents(parsed).filter(
      ({ at }) => readTime(at).isValid
    );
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

    const { change, changedKeys, clause, sources } = describeTextChange(parsed);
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
          ...(changedKeys === undefined ? {} : { changedKeys }),
          ...(reason === undefined ? {} : { reason }),
          signedOffAt: last.at,
          signedOffBy: last.by,
          ...(last.displayName === undefined
            ? {}
            : { signedOffByDisplayName: last.displayName }),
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

/** Warn about a `verified` event later than now. */
function checkVerifiedAhead(file: CheckedFile): RuleHit[] {
  return withConcept(file, (parsed) =>
    readTrustEvents(parsed)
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
 * Name the frontmatter that changed: its keys, all of it when they can't be
 * compared one by one, or nothing when none did.
 *
 * @param keys - The keys, as `listChangedFields` lists them.
 */
function describeFields(keys: readonly string[] | undefined): string {
  if (keys === undefined) {
    return "its frontmatter";
  }

  return keys.length === 0
    ? ""
    : `the ${nameKeys({ keys })} in its frontmatter`;
}

/**
 * Say whether a record's text changed since the base branch, or only its
 * frontmatter differs, as a clause; nothing without a base copy.
 *
 * - It names the frontmatter keys `T006` counts that changed, so whoever
 *   signs the record off knows to read them, and says the frontmatter did
 *   when its keys can't be compared one by one.
 *
 * - When its text didn't change, it names the cited sources the branch
 *   changed, as the likely reason for the re-stamp, without saying they
 *   caused it, since a re-stamp's commit doesn't say why it was made.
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
  const base = readBaseFile(file);

  if (base === undefined) {
    return {
      change: undefined,
      changedKeys: undefined,
      clause: "",
      sources: [],
    };
  }

  const changedKeys = listChangedFields({ base, file });
  const fields = describeFields(changedKeys);

  if (readBody(base.text) !== readBody(file.text)) {
    return {
      change: "text",
      changedKeys,
      clause: `; its text${fields === "" ? "" : `, and ${fields},`} changed since the base branch`,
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
  const same = "; its text is the same as on the base branch";

  if (sources.length === 0) {
    return {
      change: "frontmatter",
      changedKeys,
      clause:
        fields === ""
          ? `${same}, and only its frontmatter differs`
          : `${same}, but ${fields} changed`,
      sources,
    };
  }

  const named = nameSources(sources.map(({ resource }) => resource));
  const pronoun = sources.length === 1 ? "it" : "them";
  const check = `${named} changed on this branch, so check the record still holds against ${pronoun}`;

  return {
    change: fields === "" ? "sources" : "frontmatter",
    changedKeys,
    clause:
      fields === ""
        ? `${same}, and ${check}`
        : `${same}, but ${fields} changed, and ${check}`,
    sources,
  };
}

/** Read who last changed a record, `generated.by`, as text. */
function readChangedBy(parsed: ParsedFile): string | undefined {
  return readTimestamp(parsed.read(parsed.get("generated"), "by"));
}
