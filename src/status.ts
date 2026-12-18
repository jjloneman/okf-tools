/*
 * `okf status`: every record's trust state in one read-only report, as text
 * for a person or JSON for a program; `status-run.ts` runs it.
 *
 * - It never writes, and exits `0` whatever it finds: it reports, it doesn't
 *   judge.
 */

import type { StatusFilter } from "./options/status.ts";
import type { Candidate } from "./records.ts";
import type { LoadedRecords } from "./repo.ts";
import type { Renewals } from "./status-renewal.ts";

import { describeSigner, type Signer } from "./display-names.ts";
import {
  getTrustTier,
  isStale,
  readStatusText,
  type RecordState,
} from "./frontmatter/read.ts";
import { RECORD_STATUSES, type TrustTier } from "./frontmatter/types.ts";
import { toPathKey } from "./git.ts";
import { toTerminalLine } from "./output.ts";

/**
 * Which group `okf status` lists a record under, the first that fits, in
 * this order:
 *
 * - `changed`: signed off, then changed since, so the sign-off no longer
 *   holds, whatever its status;
 * - `draft`: `status: draft`, with no sign-off it has changed since;
 * - `unverified`: never signed off by the signer, and not a draft;
 * - `renew`: signed off and unchanged, but a file it cites changed since,
 *   so it needs signing off again;
 * - `stale`: signed off and unchanged, but past its `stale_after`, or with
 *   one that can't be read, which OKF never reads as fresh (§5.5);
 * - `settled`: signed off, unchanged, and not stale.
 */
export type StatusGroup = (typeof STATUS_GROUPS)[number];

/** One record in an `okf status` report. */
export type StatusRecord = {
  /**
   * The files it cites, from the repo root, that changed in a commit since
   * it was last written or signed off, sorted; empty unless its `state` is
   * `renew`.
   *
   * @example ["src/status.ts"]
   */
  changedSources: string[];

  /**
   * When the record was last generated, as written, or `null`.
   *
   * @example "2026-10-01T15:00:00Z"
   */
  generatedAt: null | string;

  /**
   * The group it's listed under.
   *
   * @example "changed"
   */
  group: StatusGroup;

  /**
   * Whether it's past its `stale_after`, or its `stale_after` can't be read,
   * whatever its group, since OKF never reads such a value as fresh (§5.5).
   *
   * @example false
   */
  isStale: boolean;

  /**
   * Whether its `stale_after` is there but can't be read as a time: text in
   * no form §5 allows, or a list or mapping, which leaves `staleAfter` `null`.
   *
   * @example false
   */
  isStaleAfterMalformed: boolean;

  /**
   * Its path from the repo root, with `/` separators.
   *
   * @example "docs/decisions/package-promise.md"
   */
  path: string;

  /**
   * Its `stale_after`, as written, or `null`.
   *
   * @example "2027-01-01T00:00:00Z"
   */
  staleAfter: null | string;

  /**
   * Where it stands with the signer's sign-off, as `getRecordState` judges
   * it, with a sign-off ahead of the clock counted as `changed`, and a
   * current one that a cited file changed since as `renew`, whatever its
   * group.
   *
   * @example "verified"
   */
  state: StatusState;

  /**
   * Its `status` as written, even one OKF doesn't define, or `null` when it
   * has none, which OKF reads as `stable`.
   *
   * @example "draft"
   */
  status: null | string;

  /**
   * Its trust tier, as OKF v0.3 calculates it from every actor's current
   * `verified` events, not only the signer's: `unverified`,
   * `machine-confirmed`, or `human-reviewed`.
   *
   * @example "human-reviewed"
   */
  tier: TrustTier;

  /**
   * Its `title`, or `null`.
   *
   * @example "What every export promises"
   */
  title: null | string;

  /**
   * Its `type`, which every listed record has (§3.2); `null` stays in the
   * type only so the report's shape doesn't change.
   *
   * @example "Decision"
   */
  type: null | string;

  /**
   * When the signer last signed it off, as written, or `null`.
   *
   * @example "2026-10-02T13:30:00Z"
   */
  verifiedAt: null | string;
};

/**
 * What `okf status --format json` prints.
 *
 * - The shape is public: a change to it bumps `schemaVersion`.
 */
export type StatusReport = {
  /**
   * The records listed, after any filters, in the order the bundles list
   * them.
   *
   * @example `[{ group: "draft", path: "docs/decisions/a.md", … }]`
   */
  records: StatusRecord[];

  /**
   * Why some or all records couldn't be judged for `renew`, such as a
   * shallow clone or a history git couldn't read; empty when every record
   * git lists was, which leaves out a record in a file git ignores.
   *
   * @example `["Couldn't read the history of src/a.ts: …"]`
   */
  renewalFailures: string[];

  /**
   * The version of this shape.
   *
   * @example 3
   */
  schemaVersion: typeof STATUS_SCHEMA_VERSION;

  /**
   * The files that couldn't be read as records, and why; never filtered,
   * since their state can't be known.
   *
   * @example `[{ path: "docs/decisions/b.md", reason: "…" }]`
   */
  skipped: StatusSkipped[];

  /**
   * The actor whose sign-off counts.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string;

  /**
   * The display name `okf.displayNames` gives `verifiedBy`, which a
   * sign-off would write beside it, or `null` when it gives none.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  verifiedByDisplayName: null | string;
};

/** A file `okf status` couldn't read as a record, and why. */
export type StatusSkipped = {
  /**
   * Its path from the repo root.
   *
   * @example "docs/decisions/b.md"
   */
  path: string;

  /**
   * Why it couldn't be read, naming the path.
   *
   * @example "docs/decisions/b.md can't be read: EACCES: permission denied"
   */
  reason: string;
};

/**
 * Where a record stands with the signer's sign-off: a `RecordState`, or
 * `renew` for a current sign-off that a cited file changed since.
 */
export type StatusState = "renew" | RecordState;

/** The groups, in the order a record is tested against them and listed. */
export const STATUS_GROUPS = [
  "changed",
  "draft",
  "unverified",
  "renew",
  "stale",
  "settled",
] as const;

/**
 * The version of the JSON report's shape.
 *
 * - `2` added `isStaleAfterMalformed`, and counts a malformed `stale_after`
 *   as stale.
 *
 * - `3` added the `renew` state and group, `changedSources`, and
 *   `renewalFailures`.
 *
 * - `4` added `verifiedByDisplayName`.
 */
export const STATUS_SCHEMA_VERSION = 4;

/** Each group's heading in the text report. */
const GROUP_HEADINGS: Record<StatusGroup, (signer: Signer) => string> = {
  changed: () => "Changed since sign-off",
  draft: () => "Draft",
  renew: () => "Cited file changed since sign-off",
  settled: () => "Settled",
  stale: () => "Stale",
  unverified: (signer) => `Never signed off by ${describeSigner(signer)}`,
};

/**
 * Build the report from the loaded records, keeping those that match any
 * filter, or all of them with none.
 */
export function buildStatusReport(params: {
  /**
   * The display name `okf.displayNames` gives `verifiedBy`, if any.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName: string | undefined;

  /**
   * The filters asked for; a record matching any is kept.
   *
   * @example ["draft"]
   */
  filters: readonly StatusFilter[];

  /**
   * The records read from the bundles, and the files skipped.
   *
   * @example `{ candidates: […], skipped: […] }`
   */
  loaded: LoadedRecords;

  /**
   * The cited files that changed under each record, and why any couldn't
   * be judged.
   *
   * @example `{ changedSources: new Map(), failures: [] }`
   */
  renewals: Renewals;

  /**
   * The actor whose sign-offs the report goes by.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string;
}): StatusReport {
  const { displayName, filters, loaded, renewals, verifiedBy } = params;

  const records = loaded.candidates
    .map((candidate) =>
      toStatusRecord({
        candidate,
        changedSources:
          renewals.changedSources.get(toPathKey(candidate.filePath)) ?? [],
      })
    )
    .filter(
      (record) =>
        filters.length === 0 ||
        filters.some((filter) => matchesFilter({ filter, record }))
    );

  return {
    records,
    renewalFailures: [...renewals.failures],
    schemaVersion: STATUS_SCHEMA_VERSION,
    skipped: loaded.skipped.map(({ filePath, reason }) => ({
      path: filePath,
      reason,
    })),
    verifiedBy,
    verifiedByDisplayName: displayName ?? null,
  };
}

/**
 * Word the report for a person: each group that has records, under its
 * heading with a count, then the skipped files.
 */
export function formatStatusText(params: {
  /**
   * Whether a filter narrowed the report, so an empty one says so.
   *
   * @example true
   */
  hasFilters: boolean;

  /** The report to word. @example `{ records: […], … }` */
  report: StatusReport;
}): string {
  const { hasFilters, report } = params;
  const sections: string[] = [];

  for (const group of STATUS_GROUPS) {
    const records = report.records.filter((record) => record.group === group);

    if (records.length > 0) {
      sections.push(
        [
          `${GROUP_HEADINGS[group]({ by: report.verifiedBy, displayName: report.verifiedByDisplayName ?? undefined })} (${records.length})`,
          ...records.map((record) => `  ${describeRecord(record)}`),
        ].join("\n")
      );
    }
  }

  if (sections.length === 0) {
    sections.push(hasFilters ? "No records match." : "No records.");
  }

  if (report.skipped.length > 0) {
    sections.push(
      [
        `Skipped (${report.skipped.length})`,
        ...report.skipped.map(({ reason }) => indentReason(reason)),
      ].join("\n")
    );
  }

  return sections.join("\n\n");
}

/** Group a record: the first of `STATUS_GROUPS` that fits it. */
export function groupRecord(params: {
  /** Whether the record's `stale_after` has passed. @example false */
  isStale: boolean;

  /** Where the record stands against its sign-off. @example "verified" */
  state: StatusState;

  /** The record's `status` field, if it has one. @example "draft" */
  status: string | undefined;
}): StatusGroup {
  const { state, status } = params;

  if (state === "changed") {
    return "changed";
  }

  if (status === RECORD_STATUSES.draft) {
    return "draft";
  }

  if (state === "unverified" || state === "renew") {
    return state;
  }

  return params.isStale ? "stale" : "settled";
}

/**
 * Word one record's line: its path, then its status, sign-off, staleness,
 * and the cited files changed since its sign-off, as far as it has them.
 */
function describeRecord(record: StatusRecord): string {
  const details = [
    record.status === null ? "no status" : `status ${record.status}`,
    record.verifiedAt === null
      ? "never signed off"
      : `signed off ${record.verifiedAt}`,
  ];

  if (record.generatedAt !== null) {
    details.push(`generated ${record.generatedAt}`);
  }

  // A draft can need signing off again too, so this isn't left to the
  // group's heading; one detail a file, since a path can hold a space.
  for (const changed of record.changedSources) {
    details.push(`cited ${changed} changed since`);
  }

  // A malformed `stale_after` is stale too (§5.5), so it's shown as
  // malformed rather than given a date it doesn't have.
  if (record.isStaleAfterMalformed) {
    details.push(
      record.staleAfter === null
        ? "stale_after isn't one value, so it counts as stale"
        : `stale_after ${record.staleAfter} can't be read as a time, so it counts as stale`
    );
  } else if (record.isStale) {
    details.push(`stale since ${String(record.staleAfter)}`);
  }

  return toTerminalLine(`${record.path}: ${details.join(", ")}`);
}

/**
 * Indent a skipped file's reason under its heading, its later lines, such as
 * a YAML error's excerpt, further still.
 */
function indentReason(reason: string): string {
  return reason
    .split("\n")
    .map((line, index) => {
      const shown = toTerminalLine(line);

      if (shown === "") {
        return shown;
      }

      return index === 0 ? `  ${shown}` : `    ${shown}`;
    })
    .join("\n");
}

/** Whether a record matches one filter. */
function matchesFilter(params: {
  /** The filter to test the record against. @example "stale" */
  filter: StatusFilter;

  /**
   * The record to test.
   *
   * @example `{ filePath: "docs/decisions/a.md", group: "changed", … }`
   */
  record: StatusRecord;
}): boolean {
  const { filter, record } = params;
  const matches: Record<StatusFilter, boolean> = {
    changed: record.state === "changed",
    draft: record.status === RECORD_STATUSES.draft,
    renew: record.state === "renew",
    stale: record.isStale,
  };

  return matches[filter];
}

/**
 * Read a loaded record into the report's shape, `null` for each absence,
 * as `renew` when its sign-off is current but a cited file changed since.
 */
function toStatusRecord(params: {
  /** The record, as loaded. @example `{ filePath: "docs/a.md", … }` */
  candidate: Candidate;

  /**
   * The files it cites that changed since it was last seen, sorted.
   *
   * @example ["src/a.ts"]
   */
  changedSources: readonly string[];
}): StatusRecord {
  const { candidate } = params;
  const { filePath, summary, text } = candidate;
  const isPastStale = isStale(summary);

  // Only a current sign-off can be renewed: a changed record needs one for
  // its own edit first, and an unverified one has none.
  const isRenewal =
    candidate.state === "verified" && params.changedSources.length > 0;
  const state: StatusState = isRenewal ? "renew" : candidate.state;

  // A status OKF doesn't define, even a list, is reported as written, since
  // `null` would claim the record has none.
  const status = summary.writtenStatus ?? readStatusText(text);

  return {
    changedSources: isRenewal ? [...params.changedSources] : [],
    generatedAt: summary.generatedAt ?? null,
    group: groupRecord({
      isStale: isPastStale,
      state,
      status: summary.status,
    }),
    isStale: isPastStale,
    isStaleAfterMalformed: summary.isStaleAfterMalformed === true,
    path: filePath,
    staleAfter: summary.staleAfter ?? null,
    state,
    status: status === undefined || status === "" ? null : status,
    tier: getTrustTier(summary),
    title: summary.title ?? null,
    type: summary.type,
    verifiedAt: summary.verifiedAt ?? null,
  };
}
