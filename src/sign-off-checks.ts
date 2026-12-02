/*
 * The checks `okf sign-off` makes before it signs anything, and the git
 * work it does on the pull request's checkout.
 *
 * - The signer is read from the default branch's remote-tracking ref, by
 *   its full name, so a tag named like it can't stand in for it.
 *
 * - A thread's blob is compared with the checkout's own, never GitHub's
 *   live answer, so a force-push between the two can't pass the check on
 *   text the checkout doesn't hold.
 */
import type { GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";

import { findSigner } from "./config.ts";
import { readTextAt } from "./git-blobs.ts";
import { runGit, writeConfigValue } from "./git.ts";
import { describeError } from "./output.ts";

/** The pull request's head the checkout is at. */
export type CheckedHead = {
  /** Its branch, which the workflow pushes to. @example "topic" */
  branch: string;

  /** Its commit. @example "4c2a9f0e8b1d" */
  sha: string;
};

/** The access a person needs to sign off: GitHub's legacy base roles. */
const SIGNING_PERMISSIONS: ReadonlySet<string> = new Set(["admin", "write"]);

/**
 * Check the checkout is the pull request's head, in this repo, so the
 * commit can be pushed to its branch.
 *
 * @returns the branch, and the commit.
 */
export async function checkHead(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** The repo, as `owner/name`. @example "jjloneman/okf-tools" */
  fullName: string;

  /** The checkout's root. @example "/repo" */
  repoRoot: string;
}): Promise<Outcome<CheckedHead>> {
  const { client, fullName, repoRoot } = params;
  const head = await client.readPullHead();

  if (!head.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read the pull request: ${head.reason}`,
    };
  }

  if (!head.value.isOpen) {
    return {
      isOk: false,
      reason:
        "The pull request isn't open, so there's no branch to sign off on.",
    };
  }

  if (head.value.repo !== fullName) {
    return {
      isOk: false,
      reason:
        "The pull request's branch isn't in this repo, so it can't be signed off from GitHub.",
    };
  }

  let checkedOut: string;

  try {
    checkedOut = runGit({ args: ["rev-parse", "HEAD"], repoRoot }).trim();
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read the checkout's commit: ${describeError(error)}`,
    };
  }

  return checkedOut === head.value.sha
    ? { isOk: true, value: { branch: head.value.branch, sha: checkedOut } }
    : {
        isOk: false,
        reason: `The pull request moved on to ${head.value.sha} after this run checked out ${checkedOut}; run it again.`,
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
  client: GitHubClient;

  /** The branch that holds `okf.signers`. @example "main" */
  defaultBranch: string;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** The checkout's root, whose remote has the branch. @example "/repo" */
  repoRoot: string;
}): Promise<Outcome<string>> {
  const { client, defaultBranch, login, repoRoot } = params;
  const text = readTextAt({
    filePath: "package.json",
    ref: `refs/remotes/origin/${defaultBranch}`,
    repoRoot,
  });

  if (!text.isOk) {
    return text;
  }

  const actor = findSigner({ login, packageJsonText: text.value });

  if (!actor.isOk) {
    return actor;
  }

  if (actor.value === undefined) {
    return {
      isOk: false,
      reason: `${login} isn't in \`okf.signers\` on ${defaultBranch}, so can't sign off from GitHub.`,
    };
  }

  const permission = await client.readPermission(login);

  if (!permission.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read ${login}'s access: ${permission.reason}`,
    };
  }

  return SIGNING_PERMISSIONS.has(permission.value)
    ? { isOk: true, value: actor.value }
    : {
        isOk: false,
        reason: `${login} has ${permission.value} access, and signing off needs write.`,
      };
}

/**
 * Read each named file's blob as the checkout's commit holds it, in one
 * `git ls-tree`.
 *
 * @returns each file's blob, by its path from the repo root; a file the
 *   commit doesn't have is left out.
 */
export function readCheckoutBlobs(params: {
  /** The files, from the repo root. @example ["kb/a.md"] */
  paths: readonly string[];

  /** The checkout's root. @example "/repo" */
  repoRoot: string;
}): Outcome<Map<string, string>> {
  const { paths, repoRoot } = params;
  const blobs = new Map<string, string>();

  if (paths.length === 0) {
    return { isOk: true, value: blobs };
  }

  try {
    const entries = runGit({
      args: ["ls-tree", "-z", "HEAD", "--", ...paths],
      repoRoot,
    }).split("\0");

    for (const entry of entries) {
      const match = /^\S+ blob (?<blob>\S+)\t/u.exec(entry);

      if (match !== null) {
        blobs.set(entry.slice(match[0].length), String(match[1]));
      }
    }

    return { isOk: true, value: blobs };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read the checkout's records: ${describeError(error)}`,
    };
  }
}

/**
 * Commit as the GitHub App's bot user, by its ID, so GitHub links the
 * commit to the app; with no app named, the checkout's identity is kept.
 */
export async function setGitIdentity(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: Pick<GitHubClient, "readUserId">;

  /** The checkout's root. @example "/repo" */
  repoRoot: string;

  /** The app's slug, or nothing outside the workflow. @example "okf-sign-off" */
  slug: string | undefined;
}): Promise<Outcome<void>> {
  const { client, repoRoot, slug } = params;

  if (slug === undefined || slug === "") {
    return { isOk: true, value: undefined };
  }

  const login = `${slug}[bot]`;
  const id = await client.readUserId(login);

  if (!id.isOk) {
    return {
      isOk: false,
      reason: `Couldn't read ${login}'s user ID: ${id.reason}`,
    };
  }

  const identity = [
    ["user.name", login],
    ["user.email", `${String(id.value)}+${login}@users.noreply.github.com`],
  ] as const;

  for (const [key, value] of identity) {
    const written = writeConfigValue({ key, repoRoot, value });

    if (!written.isOk) {
      return written;
    }
  }

  return { isOk: true, value: undefined };
}
