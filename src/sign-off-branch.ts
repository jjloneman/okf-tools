/*
 * The dashboard's standing pull request, and the branch it's from: bring
 * both in line with the sign-offs that wait.
 *
 * - The branch is always one commit on top of the default branch's, made
 *   whole each time from the sign-offs given, so nothing anyone pushed to it
 *   stays, and no merge is ever needed.
 *
 * - Nothing is written while the sign-offs are what the last run left and
 *   the branch changes exactly their files, so a push that changes no record
 *   waiting starts no checks on the pull request. The branch itself is
 *   compared, since the issue's lines could name any commit.
 *
 * - With no sign-off left, the pull request is closed first, then the branch
 *   is emptied, so a run that fails between them leaves nothing to merge. The
 *   branch is never deleted.
 */

import type { StandingClient } from "./github-standing.ts";
import type { Outcome } from "./outcome.ts";

import { wordStandingPull } from "./dashboard-sign-off-text.ts";
import { type FileText, toGitBlobId } from "./github-contents.ts";
import {
  isSameSignOffs,
  type Standing,
  type StandingSignOff,
} from "./standing-lines.ts";

/** What the standing pull request is now, before a run changes it. */
export type StandingState = {
  /** The commit its branch is at, if there's a branch. @example "9f3c…" */
  branchCommit: string | undefined;

  /** Its number, if one is open. @example 512 */
  openPull: number | undefined;

  /**
   * What the dashboard says waits on it, if anything.
   *
   * @example `{ commit: "9f3c…", number: 512, signOffs: [] }`
   */
  recorded: Standing | undefined;
};

/** The branch the standing pull request is from. */
export const STANDING_BRANCH = "okf-sign-off/dashboard";

/** Bring the branch and its pull request in line with the sign-offs. */
export async function syncStandingPull(params: {
  /** The repo's default branch. @example "main" */
  base: string;

  /** The calls it makes. @example `createStandingClient(target)` */
  client: StandingClient;

  /** The signed records. @example `[{ path: "docs/a.md", text: "…" }]` */
  files: readonly FileText[];

  /** The default branch's commit the records were read at. @example "4c2a…" */
  head: string;

  /**
   * The commit message, or `undefined` with nothing signed.
   *
   * @example "docs(kb): 📝 verify 1 decision record"
   */
  message: string | undefined;

  /** The repo's page. @example "https://github.com/jjloneman/okf-tools" */
  repoUrl: string;

  /** Every sign-off that waits, sorted by path. @example [] */
  signOffs: readonly StandingSignOff[];

  /** What it is now. @example `{ openPull: 512, … }` */
  state: StandingState;
}): Promise<Outcome<Standing | undefined>> {
  const { base, client, files, head, message, repoUrl, signOffs, state } =
    params;
  const { branchCommit, openPull, recorded } = state;

  if (message === undefined) {
    return emptyStanding({ client, head, state });
  }

  if (
    recorded !== undefined &&
    recorded.number === openPull &&
    recorded.commit === branchCommit &&
    isSameSignOffs({ after: signOffs, before: recorded.signOffs })
  ) {
    const changes = await client.readChanges({
      base: head,
      commit: branchCommit,
    });

    if (!changes.isOk) {
      return changes;
    }

    if (isExactly({ changes: changes.value, files })) {
      return { isOk: true, value: recorded };
    }
  }

  const commit = await client.commitFiles({ files, message, parent: head });

  if (!commit.isOk) {
    return commit;
  }

  const moved = await client.moveBranch({
    branch: STANDING_BRANCH,
    commit: commit.value,
    isNew: branchCommit === undefined,
  });

  if (!moved.isOk) {
    return moved;
  }

  // Read again, since someone may have merged or closed it meanwhile: what
  // it held is then settled, and the next run takes any check still open.
  const open = await client.findOpenPull({ base, branch: STANDING_BRANCH });

  if (!open.isOk) {
    return open;
  }

  if (openPull !== undefined && open.value === undefined) {
    return { isOk: true, value: undefined };
  }

  const text = {
    body: wordStandingPull({ commit: head, repoUrl, signOffs }),
    title: message.split("\n", 1).join(""),
  };
  const number: Outcome<number> =
    open.value === undefined
      ? await client.createPull({ ...text, base, branch: STANDING_BRANCH })
      : await editPull({ client, number: open.value, text });

  return number.isOk
    ? {
        isOk: true,
        value: { commit: commit.value, number: number.value, signOffs },
      }
    : number;
}

/** Change the pull request's text, and hand its number back. */
async function editPull(params: {
  /** The calls it makes. @example `createStandingClient(target)` */
  client: StandingClient;

  /** Its number. @example 512 */
  number: number;

  /** Its new title and text. @example `{ body: "…", title: "…" }` */
  text: {
    /** Its text. @example "Merge this to finish verifying these 2 records…" */
    body: string;

    /** Its title. @example "docs(kb): 📝 verify 2 decision records" */
    title: string;
  };
}): Promise<Outcome<number>> {
  const { client, number, text } = params;
  const edited = await client.updatePull({ ...text, number });

  return edited.isOk ? { isOk: true, value: number } : edited;
}

/** Close the pull request, then empty its branch, when one is open. */
async function emptyStanding(params: {
  /** The calls it makes. @example `createStandingClient(target)` */
  client: StandingClient;

  /** The default branch's commit. @example "4c2a9f0e8b1d…" */
  head: string;

  /** What it is now. @example `{ openPull: 512, … }` */
  state: StandingState;
}): Promise<Outcome<undefined>> {
  const { client, head, state } = params;

  if (state.openPull !== undefined) {
    const closed = await client.closePull(state.openPull);

    if (!closed.isOk) {
      return closed;
    }

    const emptied = await client.moveBranch({
      branch: STANDING_BRANCH,
      commit: head,
      isNew: false,
    });

    if (!emptied.isOk) {
      return emptied;
    }
  }

  return { isOk: true, value: undefined };
}

/** Whether a branch changes the given files to their text, and no other. */
function isExactly(params: {
  /** Each file it changes, with its blob. @example `new Map()` */
  changes: ReadonlyMap<string, string>;

  /** The files it should change. @example `[{ path: "docs/a.md", … }]` */
  files: readonly FileText[];
}): boolean {
  const { changes, files } = params;

  return (
    changes.size === files.length &&
    files.every(
      ({ path, text }) =>
        changes.get(path) === toGitBlobId(Buffer.from(text, "utf8"))
    )
  );
}
