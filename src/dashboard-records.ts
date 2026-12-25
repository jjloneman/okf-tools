/*
 * Which records on the checked-out commit wait to be verified, for
 * `okf dashboard`: read with `okf status`'s own loader, rules and `T007`,
 * but judged by every signer, not by one.
 *
 * - A record is settled once any signer's sign-off is current and no file it
 *   cites changed since, so with one signer the list is the records
 *   `okf status` says need a sign-off.
 *
 * - It lists what a commit holds, since each row names a blob and a commit,
 *   so a bundle with uncommitted changes fails the read.
 *
 * - A record a sign-off would refuse is still listed, with why, though
 *   `okf status` reads it as any other.
 */

import type { Verification } from "./frontmatter/types.ts";
import type { Outcome } from "./outcome.ts";
import type { Candidate } from "./records.ts";
import type { BundleContext } from "./run-context.ts";

import {
  type DisplayNames,
  findDisplayName,
  findEventDisplayName,
} from "./display-names.ts";
import { isVerifiedAhead } from "./frontmatter/read.ts";
import { findLatestIndex } from "./frontmatter/shared.ts";
import { readLocalObjectIds } from "./git-objects.ts";
import { readStatusPaths } from "./git-paths.ts";
import { isShallowRepo, runGit, toPathKey } from "./git.ts";
import { checkRecordText } from "./record-text.ts";
import { loadCandidates, type LoadedRecords } from "./repo.ts";
import { describeSignOffDiff, type SignOffDiff } from "./sign-off-diff.ts";
import { readSignOffDiffs } from "./sign-off-diffs.ts";
import { readRenewals } from "./status-renewal.ts";

/** What `okf dashboard` read of the records. */
export type DashboardRecords = {
  /** The commit the records were read at, as a full ID. @example "4c2a9f0…" */
  head: string;

  /**
   * Why each record or history that couldn't be read wasn't, so the list
   * may be missing some; empty when everything was read.
   *
   * @example ["docs/decisions/b.md: frontmatter isn't valid YAML: …"]
   */
  unread: readonly string[];

  /**
   * The records that wait, in the bundles' order.
   *
   * @example `[{ blob: "3b18…", path: "docs/decisions/a.md", … }]`
   */
  waiting: readonly WaitingRecord[];
};

/** Why a record waits to be verified. */
export type WaitingReason =
  | {
      /**
       * Its newest sign-off is dated ahead of the clock, so nothing says what
       * changed since.
       *
       * @example "ahead"
       */
      kind: "ahead";

      /**
       * That sign-off.
       *
       * @example `{ at: "2030-01-01T00:00:00Z", by: "human:jjloneman" }`
       */
      signOff: Verification;
    }
  | {
      /**
       * The cited files that changed, from the repo root, sorted.
       *
       * @example ["src/a.ts"]
       */
      cited: readonly string[];

      /** A file it cites changed since it was verified. @example "renew" */
      kind: "renew";

      /**
       * The newest current sign-off any signer made.
       *
       * @example `{ at: "2026-10-02T13:30:00Z", by: "human:jjloneman" }`
       */
      signOff: Verification;
    }
  | {
      /**
       * What changed in it since the sign-off, as `okf diff` prints it, or
       * `undefined` when no commit shows what was signed off.
       *
       * @example
       * ```ts
       * "@@ -5 +5 @@\n-Body text.\n+New body text.\n"
       * ```
       */
      diff: string | undefined;

      /** It changed since a signer verified it. @example "changed" */
      kind: "changed";

      /**
       * The newest sign-off any signer made.
       *
       * @example `{ at: "2026-10-02T13:30:00Z", by: "human:jjloneman" }`
       */
      signOff: Verification;
    }
  | {
      /** No signer ever verified it. @example "unverified" */
      kind: "unverified";
    };

/** A record that waits to be verified. */
export type WaitingRecord = {
  /** Its blob at the commit read. @example "3b18e512dba79e4c8300dd08" */
  blob: string;

  /** Its path from the repo root. @example "docs/decisions/a.md" */
  path: string;

  /**
   * Why no signer's sign-off would be taken as the record stands, or
   * `undefined` when one would.
   *
   * @example "generated.at is ahead of the clock; fix its time zone"
   */
  refusal: string | undefined;

  /** Its text at the commit read. @example `"---\ntype: Decision\n---\n"` */
  text: string;

  /** Its `title`, if it has one. @example "What every export promises" */
  title: string | undefined;

  /** Why it waits. @example `{ kind: "unverified" }` */
  why: WaitingReason;
};

/** A record, and the sign-off that says most about it. */
type JudgedRecord = {
  /**
   * The record, its state read for the signer whose sign-off is named, or
   * for the first signer when no one signed it off.
   *
   * @example `{ filePath: "docs/decisions/a.md", state: "changed", … }`
   */
  candidate: Candidate;

  /**
   * The newest current sign-off any signer made, or the newest of any when
   * none is current, or `undefined` when no signer made one.
   *
   * @example `{ at: "2026-10-02T13:30:00Z", by: "human:jjloneman" }`
   */
  signOff: undefined | Verification;
};

/** A record as one signer who signed it off sees it. */
type SignedView = {
  /** The record, its state read for the signer. @example candidate */
  candidate: Candidate;

  /**
   * The signer's sign-off.
   *
   * @example `{ at: "2026-10-02T13:30:00Z", by: "human:jjloneman" }`
   */
  signOff: Verification;
};

/** A record as each signer sees it. */
type SignerViews = {
  /** The record as the first signer sees it. @example candidate */
  first: Candidate;

  /** The record as each signer who signed it off sees it. @example [] */
  signed: readonly SignedView[];
};

/**
 * Read the records on the checked-out commit that wait to be verified, or
 * why they can't be: a shallow clone, uncommitted changes in a bundle, or a
 * bundle that can't be listed.
 */
export function readDashboardRecords(params: {
  /** The repo and bundles to read. @example `buildBundleContext(…)` */
  context: BundleContext;

  /**
   * The names `okf.displayNames` gives the signers, which their sign-offs
   * would write.
   *
   * @example `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`
   */
  displayNames: DisplayNames;

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers: readonly string[];
}): Outcome<DashboardRecords> {
  const { context, displayNames, signers } = params;
  const { bundleDirs, repoRoot } = context;

  if (isShallowRepo(repoRoot)) {
    return {
      isOk: false,
      reason:
        "This is a shallow clone, so okf dashboard can't tell which records' cited files changed; fetch the full history, such as with actions/checkout's fetch-depth: 0.",
    };
  }

  const dirty = readStatusPaths({ pathspecs: bundleDirs, repoRoot });

  if (!dirty.isOk) {
    return dirty;
  }

  const [uncommitted] = dirty.value;

  if (uncommitted !== undefined) {
    return {
      isOk: false,
      reason: `${uncommitted.filePath} has uncommitted changes, and okf dashboard lists the records a commit holds; commit or stash them first.`,
    };
  }

  const loaded = loadForSigners({ context, signers });

  if (!loaded.isOk) {
    return loaded;
  }

  const { judged, skipped } = loaded.value;
  const head = runGit({ args: ["rev-parse", "HEAD"], repoRoot }).trim();
  const blobs = readLocalObjectIds({
    expressions: judged.map(({ candidate }) => `${head}:${candidate.filePath}`),
    repoRoot,
  });

  const renewals = readRenewals({
    candidates: judged.map(({ candidate }) => candidate),
    context,
    onlyPath: undefined,
  });
  const unread = [...skipped.map(({ reason }) => reason), ...renewals.failures];
  const waiting: WaitingRecord[] = [];

  // A file git ignores is loaded too, but no commit holds it.
  const held = judged.flatMap((record) => {
    const blob = blobs.get(`${head}:${record.candidate.filePath}`);

    return blob === undefined ? [] : [{ blob, record }];
  });
  const diffs = readSignOffDiffs({
    head,
    records: held.flatMap(({ record: { candidate, signOff } }) =>
      signOff !== undefined && isChanged(candidate)
        ? [
            {
              filePath: candidate.filePath,
              text: candidate.text,
              verifiedBy: signOff.by,
            },
          ]
        : []
    ),
    repoRoot,
  });

  for (const { blob, record } of held) {
    const { filePath, summary, text } = record.candidate;
    const why = readWhy({
      cited: renewals.changedSources.get(toPathKey(filePath)),
      diff: diffs.get(filePath),
      record,
    });

    if (why === undefined) {
      continue;
    }

    unread.push(...why.failures);

    waiting.push({
      blob,
      path: filePath,
      refusal: findRefusal({ displayNames, signers, text }),
      text,
      title: summary.title,
      why: why.reason,
    });
  }

  return { isOk: true, value: { head, unread, waiting } };
}

/**
 * Find why a sign-off would refuse a record as it stands, when it would
 * whoever signs, by the check `okf verify` and `okf sign-off` make.
 */
function findRefusal(params: {
  /**
   * The names the signers' sign-offs would write.
   *
   * @example `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`
   */
  displayNames: DisplayNames;

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers: readonly string[];

  /** The record's text. @example `"---\ntype: Decision\n---\n"` */
  text: string;
}): string | undefined {
  const { displayNames, signers, text } = params;
  const problems = signers.flatMap((verifiedBy) => {
    const checked = checkRecordText({
      displayName: findDisplayName({ actor: verifiedBy, displayNames }),
      isReadOnly: false,
      text,
      verifiedBy,
    });

    return checked.kind === "invalid" ? [checked.problem] : [];
  });

  return problems.length === signers.length ? problems[0] : undefined;
}

/**
 * Whether a signed record changed since its sign-off, rather than being
 * settled by it, or signed off ahead of the clock.
 */
function isChanged(candidate: Candidate): boolean {
  return candidate.state !== "verified" && !isVerifiedAhead(candidate.summary);
}

/**
 * Name the sign-off that says most about a record: the newest current one,
 * or the newest of any.
 */
function judgeRecord(views: SignerViews): JudgedRecord {
  const { first, signed } = views;
  const current = signed.filter(
    ({ candidate }) => candidate.state === "verified"
  );
  const named = current.length === 0 ? signed : current;
  const newest = named[findLatestIndex(named.map(({ signOff }) => signOff.at))];

  return newest ?? { candidate: first, signOff: undefined };
}

/**
 * Load the bundles' records once for each signer, as `okf status --by` does,
 * and judge each record by all of them.
 */
function loadForSigners(params: {
  /** The repo and bundles to read. @example `buildBundleContext(…)` */
  context: BundleContext;

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers: readonly string[];
}): Outcome<{
  /** Every record, in the bundles' order. @example [] */
  judged: JudgedRecord[];

  /** The records that couldn't be read. @example [] */
  skipped: LoadedRecords["skipped"];
}> {
  const { context, signers } = params;
  const { bundleDirs, excludeGlobs, repoRoot } = context;
  const views = new Map<string, SignerViews>();
  let skipped: LoadedRecords["skipped"] = [];

  for (const verifiedBy of signers) {
    const loaded = loadCandidates({
      bundleDirs,
      excludeGlobs,
      isReadOnly: true,
      repoRoot,
      verifiedBy,
    });

    if (!loaded.isOk) {
      return loaded;
    }

    // Whether a record can be read doesn't turn on who signs it off.
    ({ skipped } = loaded.value);

    for (const candidate of loaded.value.candidates) {
      const { filePath, summary } = candidate;
      const { first, signed } = views.get(filePath) ?? {
        first: candidate,
        signed: [],
      };
      const { verifiedAt } = summary;
      const displayName =
        verifiedAt === undefined
          ? undefined
          : findEventDisplayName({
              at: verifiedAt,
              by: verifiedBy,
              verifications: summary.verifications,
            });
      const view =
        verifiedAt === undefined
          ? []
          : [
              {
                candidate,
                signOff: {
                  at: verifiedAt,
                  by: verifiedBy,
                  ...(displayName === undefined ? {} : { displayName }),
                },
              },
            ];

      views.set(filePath, { first, signed: [...signed, ...view] });
    }
  }

  return {
    isOk: true,
    value: { judged: [...views.values()].map(judgeRecord), skipped },
  };
}

/**
 * Say why a record waits, or `undefined` when it doesn't, with why its diff
 * couldn't be read, if it couldn't.
 */
function readWhy(params: {
  /** The cited files that changed, if any. @example ["src/a.ts"] */
  cited: readonly string[] | undefined;

  /**
   * What changed in it since its sign-off, or `undefined` for a record that
   * didn't change since.
   *
   * @example `{ isOk: true, value: { kind: "diff", … } }`
   */
  diff: Outcome<SignOffDiff> | undefined;

  /** The record and its sign-off. @example `{ candidate, signOff }` */
  record: JudgedRecord;
}):
  | {
      /** Why its diff couldn't be read, if so. @example [] */
      failures: readonly string[];

      /** Why it waits. @example `{ kind: "unverified" }` */
      reason: WaitingReason;
    }
  | undefined {
  const { cited, diff, record } = params;
  const { candidate, signOff } = record;

  if (signOff === undefined) {
    return { failures: [], reason: { kind: "unverified" } };
  }

  if (candidate.state === "verified") {
    return cited === undefined
      ? undefined
      : { failures: [], reason: { cited, kind: "renew", signOff } };
  }

  if (diff === undefined) {
    return { failures: [], reason: { kind: "ahead", signOff } };
  }

  const { filePath } = candidate;

  if (!diff.isOk) {
    return {
      failures: [`${filePath}: ${diff.reason}`],
      reason: { diff: undefined, kind: "changed", signOff },
    };
  }

  // Any other kind holds the whole record, which its row links to.
  const body =
    diff.value.kind === "diff"
      ? describeSignOffDiff({
          diff: diff.value,
          filePath,
          verifiedBy: signOff.by,
        }).body
      : undefined;

  return { failures: [], reason: { diff: body, kind: "changed", signOff } };
}
