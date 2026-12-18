/*
 * The records `okf sign-off` reads through GitHub's contents API, and the
 * sign-off it makes in memory, with the refusals `okf verify` makes on a
 * checkout, so a record it wouldn't sign there isn't signed here either.
 *
 * - The config, `okf.bundles`, `okf.exclude` and `okf.style`, is read from
 *   `package.json` at the head, as `okf verify` reads the checkout's.
 *
 * - A record is checked against the blob GitHub names for its path, so a
 *   symlink, whose text the contents API follows to its target, is refused,
 *   as `okf verify` refuses one.
 */

import path from "node:path";

import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { RunContext } from "./run-context.ts";
import type { CheckedHead } from "./sign-off-checks.ts";
import type { Refusal, SignTarget } from "./sign-off-plan.ts";

import { readOkfConfig } from "./config.ts";
import { formatOwnText } from "./draft-wording.ts";
import { signOffRecord } from "./frontmatter/sign-off.ts";
import { ENTRY_STYLES } from "./frontmatter/types.ts";
import {
  type FileText,
  readRepoText,
  type RepoFile,
} from "./github-contents.ts";
import { describeError } from "./output.ts";
import { checkRecordText } from "./record-text.ts";
import {
  buildCommitMessage,
  type Candidate,
  currentTimestamp,
} from "./records.ts";
import { isRecordName, matchExcluded } from "./repo-paths.ts";
import { canRenew } from "./sign-off-renewal.ts";
import { checkCitedSources } from "./sign-off-sources.ts";

/** The records read at a commit, and those that couldn't be. */
export type RecordFiles = {
  /**
   * Each record that couldn't be read, and why.
   *
   * @example `[{ path: "kb/a.md", reason: "couldn't be read at the head: …" }]`
   */
  failed: readonly Refusal[];

  /**
   * Each record read, by its path; one nothing is at is left out.
   *
   * @example `new Map([["kb/a.md", { bytes, sha: "78981922", type: "file" }]])`
   */
  files: ReadonlyMap<string, RepoFile>;
};

/** One record to sign off: who signs it, and when. */
export type Signature = {
  /** Who signs. @example "human:jjloneman" */
  actor: string;

  /** The sign-off time, in UTC. @example "2026-12-02T20:00:00Z" */
  at: string;

  /**
   * The display name written beside the actor, from `okf.displayNames` on
   * the default branch; none when it gives none.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName?: string | undefined;

  /**
   * Whether its line lists it to sign off again, so the signer may have
   * signed it off already.
   *
   * @example false
   */
  isRenewal: boolean;

  /** The record, from the repo root. @example "kb/a.md" */
  path: string;
};

/** The records signed off in memory, and those refused. */
export type SignedRecords = {
  /**
   * Each signed record's new text, sorted by path.
   *
   * @example `[{ path: "kb/a.md", text: "---\nstatus: stable\n---\n" }]`
   */
  files: readonly FileText[];

  /**
   * The commit message, as `okf verify` builds it, or `undefined` when
   * nothing was signed.
   *
   * @example `"docs(kb): 📝 verify 1 decision record\n\n- A (a.md)"`
   */
  message: string | undefined;

  /**
   * The records it won't sign, and why, in the order asked for.
   *
   * @example
   * ```ts
   * [{ path: "kb/b.md", reason: "is already signed off by human:jj" }]
   * ```
   */
  refused: readonly Refusal[];
};

/** What `okf verify` reads from the `okf` block to sign records off. */
export type SignOffConfig = Pick<
  RunContext,
  "bundleDirs" | "excludeGlobs" | "style"
>;

/**
 * How many files are read at once: well under the 100 requests at once
 * GitHub's secondary rate limit allows, as its REST docs say.
 */
const READS_AT_ONCE = 10;

/**
 * Read each file at a commit, a few at a time, so one that can't be read
 * is refused on its own.
 */
export async function readRecordFiles(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "readFile">;

  /** The files, from the repo root. @example ["kb/a.md"] */
  paths: readonly string[];

  /** The commit to read at. @example "4c2a9f0e8b1d" */
  ref: string;
}): Promise<RecordFiles> {
  const { client, paths, ref } = params;
  const failed: Refusal[] = [];
  const files = new Map<string, RepoFile>();

  for (let start = 0; start < paths.length; start += READS_AT_ONCE) {
    const reads = await Promise.all(
      paths.slice(start, start + READS_AT_ONCE).map(async (filePath) => ({
        filePath,
        read: await client.readFile({ path: filePath, ref }),
      }))
    );

    for (const { filePath, read } of reads) {
      if (!read.isOk) {
        failed.push({
          path: filePath,
          reason: `couldn't be read at the head: ${formatOwnText(read.reason)}`,
        });
      } else if (read.value !== undefined) {
        files.set(filePath, read.value);
      }
    }
  }

  return { failed, files };
}

/**
 * Read `okf.bundles`, `okf.exclude` and `okf.style` from `package.json` at
 * a commit, as `okf verify` reads them from the checkout.
 *
 * - A bundle outside the repo is refused, as `okf verify` refuses one.
 *
 * - Each failure names whose file it is, the pull request's unless given.
 */
export async function readSignOffConfig(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "readFile">;

  /**
   * Whose `package.json` it is, for the failures.
   *
   * @example "the default branch"
   */
  owner?: string;

  /** The commit to read at. @example "4c2a9f0e8b1d" */
  ref: string;
}): Promise<Outcome<SignOffConfig>> {
  const { client, owner = "the pull request", ref } = params;
  const ownerAtStart = `${owner.charAt(0).toUpperCase()}${owner.slice(1)}`;
  const file = await client.readFile({ path: "package.json", ref });

  if (!file.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read ${owner}'s package.json: ${file.reason}`,
    };
  }

  if (file.value === undefined) {
    return {
      isOk: false,
      reason: `${ownerAtStart} has no package.json, so it names no bundles to verify records in.`,
    };
  }

  const text = readRepoText(file.value);

  if (!text.isOk) {
    return {
      isOk: false,
      reason: `${ownerAtStart}'s package.json ${text.reason}.`,
    };
  }

  const read = readOkfConfig(text.value);

  if (!read.isOk) {
    return {
      isOk: false,
      reason: `${ownerAtStart}'s package.json can't be read: ${formatOwnText(read.reason)}`,
    };
  }

  const {
    bundles = [],
    exclude = [],
    style = ENTRY_STYLES.match,
  } = read.config;

  if (bundles.length === 0) {
    return {
      isOk: false,
      reason: `${ownerAtStart}'s package.json names no bundles in \`okf.bundles\`, so no record can be verified.`,
    };
  }

  const bundleDirs = bundles.map((dir) => path.posix.normalize(dir));
  const outside = bundleDirs.find(
    (dir) => dir === ".." || dir.startsWith("../") || path.posix.isAbsolute(dir)
  );

  if (outside !== undefined) {
    return {
      isOk: false,
      reason: `${ownerAtStart}'s \`okf.bundles\` names ${formatOwnText(outside)}, which is outside the repo.`,
    };
  }

  return {
    isOk: true,
    value: {
      bundleDirs: bundleDirs.map((dir) => dir.replace(/(?<=.)\/$/u, "")),
      excludeGlobs: exclude,
      style,
    },
  };
}

/**
 * Sign each record off in memory as whoever signs it, at their own time,
 * refusing each one `okf verify` would refuse or skip.
 */
export function signEach(params: {
  /** The bundles and the style. @example `{ bundleDirs: ["kb"], … }` */
  config: SignOffConfig;

  /**
   * Each record as the commit holds it.
   *
   * @example `new Map([["kb/a.md", { bytes, sha: "78981922", type: "file" }]])`
   */
  files: ReadonlyMap<string, RepoFile>;

  /** The records, and who signs each. @example `[{ path: "kb/a.md", … }]` */
  signatures: readonly Signature[];
}): SignedRecords {
  const { config, files, signatures } = params;
  const { bundleDirs, style } = config;
  const isExcluded = matchExcluded(config.excludeGlobs);
  const refused: Refusal[] = [];
  const selected: Candidate[] = [];
  const signed: FileText[] = [];

  for (const signature of signatures) {
    const { actor, at, displayName, isRenewal, path: filePath } = signature;
    const loaded = loadRecord({
      actor,
      displayName,
      file: files.get(filePath),
      isRecord: isRecordName({ bundleDirs, filePath }) && !isExcluded(filePath),
      isRenewal,
    });

    if (!loaded.isOk) {
      refused.push({ path: filePath, reason: loaded.reason });
      continue;
    }

    const { text } = loaded.value;

    // Loading checked the same text for the sign-off, so this guards against
    // the two checks ever disagreeing, as for a time it can't write.
    const result = signOffRecord({
      at,
      displayName,
      style,
      text,
      verifiedBy: actor,
    });

    if (result.isOk) {
      selected.push({ filePath, ...loaded.value });
      signed.push({ path: filePath, text: result.text });
    } else {
      refused.push({
        path: filePath,
        reason: `can't be verified: ${formatOwnText(result.reason)}`,
      });
    }
  }

  return {
    files: signed,
    message:
      selected.length === 0
        ? undefined
        : buildCommitMessage({ bundleDirs, selected }),
    refused,
  };
}

/**
 * Sign the planned records off in memory, then commit them in one commit
 * on the pull request's branch, only while it's still at the head the run
 * read them at.
 *
 * - A record whose cited files changed since its draft comment's commit is
 *   refused first, as `sign-off-sources.ts` checks.
 *
 * @returns the records signed and refused, and the commit, if any.
 */
export async function signPlanned(params: {
  /** Who signs. @example "human:jjloneman" */
  actor: string;

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "createCommit" | "readObjectIds">;

  /** The config as the head holds it, once read. @example `readConfig()` */
  config: Promise<Outcome<SignOffConfig>>;

  /**
   * The display name written beside the actor, if any.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName: string | undefined;

  /**
   * The records as the head holds them.
   *
   * @example `new Map([["kb/a.md", { bytes, sha: "78981922", type: "file" }]])`
   */
  files: ReadonlyMap<string, RepoFile>;

  /** The head the records were read at. @example `{ branch: "topic", sha }` */
  head: CheckedHead;

  /** How to ask again, as a clause. @example "start a new run" */
  retry: string;

  /**
   * The records to sign, each with the commit its draft comment names.
   *
   * @example `[{ commit: "e8da3644…", path: "kb/a.md" }]`
   */
  targets: readonly SignTarget[];
}): Promise<
  Outcome<{
    /** The new commit, or `undefined` with nothing signed. @example "9f3c" */
    commit: string | undefined;

    /** What was signed and refused. @example `{ files: [], … }` */
    records: SignedRecords;
  }>
> {
  const { actor, client, config, displayName, files, head, retry, targets } =
    params;

  if (targets.length === 0) {
    return {
      isOk: true,
      value: {
        commit: undefined,
        records: { files: [], message: undefined, refused: [] },
      },
    };
  }

  const read = await config;

  if (!read.isOk) {
    return read;
  }

  const order = targets.map(({ path: filePath }) => filePath);
  let records: SignedRecords;

  // Each refusal it knows of is a result, so this only catches the unknown,
  // such as a glob picomatch won't compile, which would end the run unsaid.
  try {
    const checked = await checkCitedSources({
      bundleDirs: read.value.bundleDirs,
      client,
      files,
      head: head.sha,
      retry,
      targets,
    });
    const signed = signRecords({
      actor,
      at: currentTimestamp(),
      config: read.value,
      displayName,
      files,
      paths: checked.unchanged,
      renewals: new Set(
        targets.flatMap(({ isRenewal, path: filePath }) =>
          isRenewal === true ? [filePath] : []
        )
      ),
    });

    records = {
      ...signed,
      refused: [...checked.refused, ...signed.refused].sort(
        (left, right) => order.indexOf(left.path) - order.indexOf(right.path)
      ),
    };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't verify the records: ${formatOwnText(describeError(error))}`,
    };
  }

  if (records.message === undefined) {
    return { isOk: true, value: { commit: undefined, records } };
  }

  const commit = await client.createCommit({
    branch: head.branch,
    expectedHeadOid: head.sha,
    files: records.files,
    message: records.message,
  });

  return commit.isOk
    ? { isOk: true, value: { commit: commit.value, records } }
    : {
        isOk: false,
        reason: `Couldn't commit the verified records to ${formatOwnText(head.branch)} over ${head.sha}: ${formatOwnText(commit.reason)}. If the branch moved on, ${retry} once the OKF check on its latest commit has run.`,
      };
}

/**
 * Sign each record off in memory as `okf verify --yes` would, refusing
 * each one it would refuse or skip, so one doesn't stop the rest.
 */
export function signRecords(params: {
  /** Who signs. @example "human:jjloneman" */
  actor: string;

  /** The sign-off time, in UTC. @example "2026-12-02T20:00:00Z" */
  at: string;

  /** The pull request's config. @example `{ bundleDirs: ["kb"], … }` */
  config: SignOffConfig;

  /**
   * The display name written beside the actor; none when not given.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName?: string | undefined;

  /**
   * Each record as the head holds it.
   *
   * @example `new Map([["kb/a.md", { bytes, sha: "78981922", type: "file" }]])`
   */
  files: ReadonlyMap<string, RepoFile>;

  /** The records to sign, from the repo root. @example ["kb/a.md"] */
  paths: readonly string[];

  /**
   * The records whose lines list them to sign off again, which the signer
   * may have signed off already; absent means none.
   *
   * @example new Set(["kb/a.md"])
   */
  renewals?: ReadonlySet<string>;
}): SignedRecords {
  const { actor, at, config, displayName, files, paths } = params;
  const renewals = params.renewals ?? new Set<string>();

  return signEach({
    config,
    files,
    signatures: paths.map((filePath) => ({
      actor,
      at,
      displayName,
      isRenewal: renewals.has(filePath),
      path: filePath,
    })),
  });
}

/**
 * Load a record's text for a sign-off, with `okf verify`'s checks, or say
 * why `okf verify` wouldn't sign it, as a clause.
 */
function loadRecord(params: {
  /** Who signs, whose state the record is read in. @example "human:jj" */
  actor: string;

  /** The display name the sign-off writes, if any. @example "Ada" */
  displayName: string | undefined;

  /** The file at the head, if any. @example `{ bytes, sha, type: "file" }` */
  file: RepoFile | undefined;

  /**
   * Whether its path names a record the config doesn't exclude.
   *
   * @example true
   */
  isRecord: boolean;

  /**
   * Whether its line in the sign-off comment lists it to sign off again.
   *
   * @example true
   */
  isRenewal: boolean;
}): Outcome<Omit<Candidate, "filePath">> {
  const { actor, displayName, file, isRecord, isRenewal } = params;

  if (!isRecord) {
    return {
      isOk: false,
      reason:
        "isn't a record in the bundles `okf.bundles` names, is under a name starting with `.`, or `okf.exclude` leaves it out",
    };
  }

  const text = readRepoText(file);

  if (!text.isOk) {
    return text;
  }

  const checked = checkRecordText({
    displayName,
    isReadOnly: false,
    text: text.value,
    verifiedBy: actor,
  });

  switch (checked.kind) {
    case "invalid": {
      return {
        isOk: false,
        reason: `can't be verified: ${formatOwnText(checked.problem)}`,
      };
    }

    case "notRecord": {
      return {
        isOk: false,
        reason: `${checked.problem}, so it isn't a record (§3.2)`,
      };
    }

    case "record": {
      return canRenew({ isRenewal, state: checked.record.state })
        ? { isOk: true, value: checked.record }
        : { isOk: false, reason: `is already verified by ${actor}` };
    }
  }
}
