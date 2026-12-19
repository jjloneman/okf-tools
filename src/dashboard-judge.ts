/*
 * Which sign-offs belong on the dashboard's standing pull request now: those
 * already waiting there that still hold, then each box a signer checked.
 *
 * - Both go through the same checks, at one commit of the default branch:
 *   the person is still a signer with write access; their check is in the
 *   issue's history, on a row the dashboard showed before they made it; the
 *   record is the text that row named; and every file it cites is the same
 *   as when the dashboard listed it.
 *
 * - Each record is signed again on the default branch's own text, dated when
 *   its box was checked, so nothing is read off the pull request's branch,
 *   which others can push to, and the same checks always give the same text.
 *
 * - A read that fails ends the run with nothing decided, since it says
 *   nothing of any record: the boxes stay checked and what waits stays.
 */

import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { CommentHistory } from "./sign-off-history.ts";
import type { StandingSignOff } from "./standing-lines.ts";

import { createTickReader, type RowTick } from "./dashboard-ticks.ts";
import { formatOwnText } from "./draft-wording.ts";
import { describeError } from "./output.ts";
import { type CheckedSigner, checkSigner } from "./sign-off-checks.ts";
import { planSignOff, type Refusal } from "./sign-off-plan.ts";
import {
  readRecordFiles,
  readSignOffConfig,
  signEach,
  type SignedRecords,
} from "./sign-off-records.ts";
import { checkCitedSources } from "./sign-off-sources.ts";

/** A check to judge, and who made it on which issue. */
export type IssueTick = {
  /** The issue they checked it on. @example 481 */
  issue: number;
} & RowTick;

/** What belongs on the standing pull request, and what doesn't. */
export type Judged = {
  /** The sign-offs that no longer hold, and why. @example [] */
  dropped: readonly OwnRefusal[];

  /**
   * The records judged that are files at the default branch's commit, so a
   * link to one there opens it; one deleted since isn't.
   *
   * @example `new Set(["docs/a.md"])`
   */
  filesAtHead: ReadonlySet<string>;

  /**
   * The records checked by people who may not sign, which only lose their
   * check, so no one else can make the run comment.
   *
   * @example ["docs/a.md"]
   */
  ignored: readonly string[];

  /**
   * Why each of those people may not sign, as sentences.
   *
   * @example ["ann isn't in `okf.signers` on main, so can't verify …"]
   */
  notSigners: readonly string[];

  /** The checks by signers that can't be taken, and why. @example [] */
  refused: readonly OwnRefusal[];

  /** The signed records, and the commit message. @example `{ files: [] }` */
  signed: Pick<SignedRecords, "files" | "message">;

  /** Every sign-off that belongs there, sorted by path. @example [] */
  signOffs: readonly StandingSignOff[];
};

/** A record that isn't signed off, why, and whose sign-off it was. */
export type OwnRefusal = {
  /** Whose it was, by login. @example "jjloneman" */
  login: string;
} & Refusal;

/** A check that holds so far, and what it signs. */
type Claim = {
  /** Who signs, as `okf.signers` maps them. @example "human:jjloneman" */
  actor: string;

  /** The commit its row's line named. @example "e8da3644c0b1…" */
  commit: string;

  /**
   * The display name written beside the actor, if any.
   *
   * @example "Wolfgang Amadeus Mozart"
   */
  displayName: string | undefined;

  /** Whether its row asked to renew a sign-off. @example false */
  isRenewal: boolean;

  /** Whether it waits on the pull request already. @example true */
  isWaiting: boolean;
} & StandingSignOff;

/** How to ask again for a record the dashboard lists. */
const RETRY = "check its box again";

/**
 * The most sign-offs that wait at once, so the hidden lines that keep them,
 * about 200 characters each, leave the issue room for its rows.
 */
export const MAX_WAITING = 100;

/** Judge what waits and what was checked, at the default branch's commit. */
export async function judgeSignOffs(params: {
  /** The calls it makes. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
    "readBranchCommit" | "readFile" | "readObjectIds" | "readPermission"
  >;

  /** The repo's default branch. @example "main" */
  defaultBranch: string;

  /** The default branch's commit, to read at. @example "4c2a9f0e8b1d…" */
  head: string;

  /**
   * Each issue's history, by its number.
   *
   * @example `new Map([[481, { body: "…", … }]])`
   */
  histories: ReadonlyMap<number, CommentHistory>;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;

  /** The boxes checked now. @example `[{ path: "docs/a.md", … }]` */
  ticks: readonly IssueTick[];

  /** The sign-offs that wait already. @example [] */
  waiting: readonly StandingSignOff[];
}): Promise<Outcome<Judged>> {
  const { client, defaultBranch, head, histories, repoUrl, ticks, waiting } =
    params;

  if (waiting.length + ticks.length === 0) {
    return {
      isOk: true,
      value: {
        dropped: [],
        filesAtHead: new Set(),
        ignored: [],
        notSigners: [],
        refused: [],
        signed: { files: [], message: undefined },
        signOffs: [],
      },
    };
  }

  const signers = await checkSigners({
    client,
    defaultBranch,
    logins: [...waiting, ...ticks].map(({ login }) => login),
  });

  if (!signers.isOk) {
    return signers;
  }

  const config = await readSignOffConfig({
    client,
    owner: "the default branch",
    ref: head,
  });

  if (!config.isOk) {
    return config;
  }

  const { failed, files } = await readRecordFiles({
    client,
    paths: [...new Set([...waiting, ...ticks].map(({ path }) => path))],
    ref: head,
  });
  const [unread] = failed;

  if (unread !== undefined) {
    return {
      isOk: false,
      reason: `${formatOwnText(unread.path)} ${unread.reason}`,
    };
  }

  const { actors, problems } = signers.value;
  const dropped: OwnRefusal[] = [];
  const ignored: string[] = [];
  const refused: OwnRefusal[] = [];
  const claims = new Map<string, Claim>();
  const blobs = new Map([...files].map(([path, { sha }]) => [path, sha]));

  // One for each issue, so its text isn't read again for every check.
  const readers = new Map(
    [...histories].map(([issue, history]) => [
      issue,
      createTickReader({ history, repoUrl }),
    ])
  );

  // What waits comes first, so it's never pushed out by a newer check.
  const asked = [
    ...waiting.map(({ at, issue, login, path }) => ({
      isWaiting: true,
      tick: { askedAt: at, issue, login, path },
    })),
    ...ticks.map((tick) => ({ isWaiting: false, tick })),
  ];

  for (const { isWaiting, tick } of asked) {
    const { askedAt, issue, login, path } = tick;
    const signer = actors.get(login);

    // An earlier run verified it, and no refresh has taken its box off yet.
    if (claims.has(path)) {
      continue;
    }

    if (signer === undefined) {
      if (isWaiting) {
        dropped.push({
          login,
          path,
          reason: `was verified by ${formatOwnText(login)}, who can't verify records now`,
        });
      } else {
        ignored.push(path);
      }

      continue;
    }

    // The signer check reads the branch as it is now, which may have moved
    // past `head` to a map that can't be read: it would write no name.
    if (!signer.displayName.isOk) {
      (isWaiting ? dropped : refused).push({
        login,
        path,
        reason: `can't be verified: ${formatOwnText(signer.displayName.reason)}`,
      });

      continue;
    }

    if (claims.size >= MAX_WAITING) {
      refused.push({
        login,
        path,
        reason: `would be more than the ${String(MAX_WAITING)} records that can wait on one pull request; merge it, then ${RETRY}`,
      });

      continue;
    }

    const isSpent = [...readers].some(
      ([number, later]) => number > issue && later.isListed(path)
    );
    const plan = planSignOff({
      anchors:
        (isSpent ? undefined : readers.get(issue)?.readAnchors(tick)) ??
        new Map(),
      askedAt,
      files: blobs,
      place: "dashboard",
      requested: [path],
      retry: RETRY,
      unread: new Map(),
    });

    (isWaiting ? dropped : refused).push(
      ...plan.refused.map((refusal) => ({ ...refusal, login }))
    );

    for (const { commit, isRenewal = false } of plan.sign) {
      claims.set(path, {
        actor: signer.actor,
        at: askedAt,

        // The plan signs only a record whose blob is its line's.
        blob: String(blobs.get(path)),
        commit,
        displayName: signer.displayName.value,
        isRenewal,
        issue,
        isWaiting,
        login,
        path,
      });
    }
  }

  // Each refusal it knows of is a result, so this only catches the unknown,
  // such as a glob picomatch won't compile.
  try {
    const targets = [...claims.values()];
    const checked = await checkCitedSources({
      bundleDirs: config.value.bundleDirs,
      client,
      files,
      head,
      place: "dashboard",
      retry: RETRY,
      targets,
    });

    if (checked.failure !== undefined) {
      return {
        isOk: false,
        reason: `Couldn't read the files the records cite: ${formatOwnText(checked.failure)}`,
      };
    }

    const unchanged = new Set(checked.unchanged);
    const sorted = [...claims.values()].sort(
      (left, right) =>
        Number(left.path > right.path) - Number(left.path < right.path)
    );
    const signed = signEach({
      config: config.value,
      files,
      signatures: sorted.filter(({ path }) => unchanged.has(path)),
    });
    const reasons = new Map(
      [...checked.refused, ...signed.refused].map(({ path, reason }) => [
        path,
        reason,
      ])
    );
    const signOffs: StandingSignOff[] = [];

    for (const claim of sorted) {
      const { at, blob, issue, isWaiting, login, path } = claim;
      const reason = reasons.get(path);

      if (reason === undefined) {
        signOffs.push({ at, blob, issue, login, path });
      } else {
        (isWaiting ? dropped : refused).push({ login, path, reason });
      }
    }

    return {
      isOk: true,
      value: {
        // One taken off and checked again since isn't off the pull request.
        dropped: dropped.filter(
          ({ path }) => !signOffs.some((signOff) => signOff.path === path)
        ),
        filesAtHead: new Set(files.keys()),
        ignored,
        notSigners: problems,
        refused,
        signed: { files: signed.files, message: signed.message },
        signOffs,
      },
    };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't verify the records: ${formatOwnText(describeError(error))}`,
    };
  }
}

/**
 * Check each person once, by login, or say why one couldn't be checked,
 * which isn't a refusal.
 */
async function checkSigners(params: {
  /** The calls it makes. @example `createGitHubClient(target)` */
  client: Parameters<typeof checkSigner>[0]["client"];

  /** The branch that holds `okf.signers`. @example "main" */
  defaultBranch: string;

  /** The people, by login. @example ["jjloneman"] */
  logins: readonly string[];
}): Promise<
  Outcome<{
    /** Who each signer signs as, by login. @example `new Map()` */
    actors: ReadonlyMap<string, CheckedSigner>;

    /** Why each other person may not sign, as sentences. @example [] */
    problems: readonly string[];
  }>
> {
  const { client, defaultBranch, logins } = params;
  const actors = new Map<string, CheckedSigner>();
  const problems: string[] = [];

  for (const login of new Set(logins)) {
    const check = await checkSigner({ client, defaultBranch, login });

    if (check.isOk) {
      actors.set(login, check.value);
    } else if (check.isUnread === true) {
      return { isOk: false, reason: check.reason };
    } else {
      problems.push(check.reason);
    }
  }

  return { isOk: true, value: { actors, problems } };
}
