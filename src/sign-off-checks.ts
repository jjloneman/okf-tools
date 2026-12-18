/*
 * The checks `okf sign-off` makes on the person and the pull request
 * before it signs anything, through GitHub's API, with no checkout.
 *
 * - The signer is read from the okf config, `okf.config.json` or
 *   `package.json`, at the default branch's commit now, found through the
 *   git refs API, which matches the branch exactly, so no branch or tag
 *   named like it can stand in for it, and a signer taken out while the run
 *   waited no longer signs.
 *
 * - The head is read once, and every later read and the commit name that
 *   commit, so a push meanwhile can't mix two heads' text.
 */

import type { GitHubClient, PullHead } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";

import { findDisplayName, readDisplayNames } from "./display-names.ts";
import { readConfigFilesAt } from "./github-config.ts";
import {
  CONFIG_FILE,
  type ConfigFiles,
  describeSetting,
  PACKAGE_JSON,
  readOkfBlock,
} from "./okf-block.ts";
import { findSigner } from "./signing-actors.ts";

/** The pull request's head, which the run reads and commits on. */
export type CheckedHead = {
  /** Its branch, which the commit goes on. @example "topic" */
  branch: string;

  /** Its commit. @example "4c2a9f0e8b1d" */
  sha: string;
};

/** Who a person who may sign off signs as. */
export type CheckedSigner = {
  /** The actor they sign as. @example "human:jjloneman" */
  actor: string;

  /**
   * The display name `okf.displayNames` gives the actor on the default
   * branch, or why that map can't be read, which stops a sign-off but not
   * `/okf leave-draft`, which writes no name.
   *
   * @example `{ isOk: true, value: "Wolfgang Amadeus Mozart" }`
   */
  displayName: Outcome<string | undefined>;
};

/** Whether a person may sign off, and who they sign as. */
export type SignerCheck =
  | {
      /** They may. @example true */
      isOk: true;

      /** Who they sign as. @example `{ actor: "human:jjloneman", … }` */
      value: CheckedSigner;
    }
  | {
      /** They may not, or no one can say. @example false */
      isOk: false;

      /**
       * Whether GitHub couldn't send a config file or the person's access,
       * so it says nothing of the person; absent when it does.
       *
       * @example true
       */
      isUnread?: true;

      /** Why not, as a sentence. @example "jj has read access, and …" */
      reason: string;
    };

/** The access a person needs to sign off: GitHub's legacy base roles. */
const SIGNING_PERMISSIONS: ReadonlySet<string> = new Set(["admin", "write"]);

/**
 * Check the pull request is open, with its branch in this repo, so a
 * commit can go on that branch.
 *
 * @returns the branch, and the commit.
 */
export function checkHead(params: {
  /** The repo, as `owner/name`. @example "jjloneman/okf-tools" */
  fullName: string;

  /**
   * The pull request's head, as GitHub answered for it.
   *
   * @example `{ branch: "topic", isOpen: true, repo: "acme/kb", sha: "4c2a" }`
   */
  head: Outcome<PullHead>;
}): Outcome<CheckedHead> {
  const { fullName, head } = params;

  if (!head.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read the pull request: ${head.reason}`,
    };
  }

  if (!head.value.isOpen) {
    return {
      isOk: false,
      reason: "The pull request isn't open, so there's nothing to do on it.",
    };
  }

  return head.value.repo === fullName
    ? { isOk: true, value: { branch: head.value.branch, sha: head.value.sha } }
    : {
        isOk: false,
        reason:
          "The pull request's branch isn't in this repo, so its records can't be verified or left as drafts from GitHub.",
      };
}

/**
 * Check the person who asked may sign off: write access, and a line in
 * `okf.signers` as the default branch holds it.
 *
 * @returns the actor they sign as.
 */
export async function checkSigner(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<
    GitHubClient,
    "readBranchCommit" | "readFile" | "readPermission"
  >;

  /** The branch that holds `okf.signers`. @example "main" */
  defaultBranch: string;

  /** Who asked, by login. @example "jjloneman" */
  login: string;
}): Promise<SignerCheck> {
  const { client, defaultBranch, login } = params;
  const readSigners = async (): Promise<Outcome<ConfigFiles>> => {
    const commit = await client.readBranchCommit(defaultBranch);

    return commit.isOk
      ? readConfigFilesAt({ client, owner: defaultBranch, ref: commit.value })
      : {
          isOk: false,
          reason: `Couldn't find ${defaultBranch} to read its okf config: ${commit.reason}`,
        };
  };
  const [files, permission] = await Promise.all([
    readSigners(),
    client.readPermission(login),
  ]);

  if (!files.isOk) {
    return { isOk: false, isUnread: true, reason: files.reason };
  }

  const block = readOkfBlock(files.value);

  // Each of these would read as no signers, so each says why instead.
  if (!block.isOk) {
    return { isOk: false, reason: `On ${defaultBranch}: ${block.reason}` };
  }

  const { source } = block.value;

  if (source === undefined) {
    return {
      isOk: false,
      reason: `${defaultBranch} has no okf config, in ${CONFIG_FILE} or ${PACKAGE_JSON}, so it names no one who signs.`,
    };
  }

  const actor = findSigner({ files: files.value, login });

  if (!actor.isOk) {
    return { isOk: false, reason: `On ${defaultBranch}: ${actor.reason}` };
  }

  if (actor.value === undefined) {
    return {
      isOk: false,
      reason: `${login} isn't in ${describeSetting({ key: "signers", source })} on ${defaultBranch}, so can't verify or leave drafts from GitHub.`,
    };
  }

  if (!permission.isOk) {
    return {
      isOk: false,
      isUnread: true,
      reason: `Couldn't read ${login}'s access: ${permission.reason}`,
    };
  }

  const names = readDisplayNames(files.value);

  return SIGNING_PERMISSIONS.has(permission.value)
    ? {
        isOk: true,
        value: {
          actor: actor.value,
          displayName: names.isOk
            ? {
                isOk: true,
                value: findDisplayName({
                  actor: actor.value,
                  displayNames: names.value,
                }),
              }
            : {
                isOk: false,
                reason: `On ${defaultBranch}: ${names.reason}`,
              },
        },
      }
    : {
        isOk: false,
        reason: `${login} has ${permission.value} access, and verifying or leaving drafts needs write.`,
      };
}
