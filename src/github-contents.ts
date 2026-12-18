/*
 * The GitHub calls that read a file and commit to a branch, for
 * `okf sign-off`, with no clone: the contents API and GraphQL's
 * `createCommitOnBranch`.
 *
 * - The contents API follows a symlink to a file in the repo, answering
 *   with the target's text under the link's own blob, so the caller
 *   checks the text against the blob (see `toGitBlobId`).
 *
 * - `createCommitOnBranch` commits as the token's owner, signed by GitHub,
 *   and only while the branch is still at `expectedHeadOid`.
 *
 * - A branch's commit is read through the git refs API, which matches the
 *   ref exactly, so no branch or tag named like it stands in for it.
 */

import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";

import type { Session } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";

import { readPath } from "./json.ts";

/** A commit to make on a branch, over the commit it must still be at. */
export type BranchCommit = {
  /** The branch, without `refs/heads/`. @example "feature/gh-57-sign-off" */
  branch: string;

  /** The commit the branch must be at. @example "4c2a9f0e8b1d" */
  expectedHeadOid: string;

  /**
   * Each file's path from the repo root, and its whole new text.
   *
   * @example `[{ path: "docs/a.md", text: "---\nstatus: stable\n---\n" }]`
   */
  files: readonly FileText[];

  /**
   * The commit message: its subject, a blank line, then its body.
   *
   * @example `"docs(decisions): 📝 verify 1 decision record\n\n- A (a.md)"`
   */
  message: string;
};

/** A file's path from the repo root, and its text. */
export type FileText = {
  /** The path, from the repo root. @example "docs/a.md" */
  path: string;

  /** The whole text. @example `"---\nstatus: stable\n---\n"` */
  text: string;
};

/** A file as the contents API answers for it. */
export type RepoFile = {
  /**
   * Its bytes, or `undefined` when GitHub sends none, as for a file over
   * 1 megabyte.
   *
   * @example `Buffer.from("a\n")`
   */
  bytes: Buffer | undefined;

  /** The blob GitHub names for the path. @example "78981922613b2afb6025" */
  sha: string;

  /** What's at the path: `file`, `symlink` or `submodule`. @example "file" */
  type: string;
};

/** What a call on a repo needs: the client, and the repo. */
export type RepoSession = {
  /** Which repo. @example `{ owner: "jjloneman", repo: "okf-tools" }` */
  target: Pick<Session["target"], "owner" | "repo">;
} & Pick<Session, "octokit">;

/** The HTTP status GitHub answers for a path or ref it doesn't have. */
export const NOT_FOUND = 404;

/**
 * Why a file over the contents API's 1-megabyte limit can't be read, for a
 * local read of a file the GitHub sign-off reads too.
 */
export const OVER_LIMIT_REASON =
  "is over 1 megabyte, more than GitHub's contents API sends, so it can't be read from GitHub";

/** The mutation that commits files to a branch. */
const COMMIT_MUTATION = /* GraphQL */ `
  mutation ($input: CreateCommitOnBranchInput!) {
    createCommitOnBranch(input: $input) {
      commit {
        oid
      }
    }
  }
`;

/**
 * Commit whole files to a branch with `createCommitOnBranch`, refused by
 * GitHub when the branch is no longer at `expectedHeadOid`.
 *
 * @returns the new commit's ID.
 */
export async function createBranchCommit(params: {
  /** The commit to make. @example `{ branch: "topic", … }` */
  commit: BranchCommit;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<string> {
  const { commit, session } = params;
  const { owner, repo } = session.target;
  const end = commit.message.indexOf("\n");
  const headline = end === -1 ? commit.message : commit.message.slice(0, end);
  const body = end === -1 ? "" : commit.message.slice(end + 1).trim();
  const answer = await session.octokit.graphql<unknown>(COMMIT_MUTATION, {
    input: {
      branch: {
        branchName: commit.branch,
        repositoryNameWithOwner: `${owner}/${repo}`,
      },
      expectedHeadOid: commit.expectedHeadOid,
      fileChanges: {
        additions: commit.files.map(({ path, text }) => ({
          contents: Buffer.from(text, "utf8").toString("base64"),
          path,
        })),
      },
      message: { body, headline },
    },
  });
  const oid = readPath({
    keys: ["createCommitOnBranch", "commit", "oid"],
    value: answer,
  });

  if (typeof oid !== "string") {
    throw new TypeError("GitHub answered without the new commit");
  }

  return oid;
}

/**
 * Read the commit a branch is at now, through the git refs API, whose
 * `ref` must name the branch exactly.
 *
 * - GitHub answered `refs/heads/main` for `heads/main` and 404 for
 *   `heads/ma`, as probed on 2026-12-03, so the answer's own ref is checked
 *   too, in case that ever loosens.
 */
export async function readBranchCommit(params: {
  /** The branch, without `refs/heads/`. @example "main" */
  branch: string;

  /** The client and repo. @example `{ octokit, target }` */
  session: RepoSession;
}): Promise<string> {
  const { branch, session } = params;
  const { owner, repo } = session.target;
  const { data } = await session.octokit.request(
    "GET /repos/{owner}/{repo}/git/ref/{ref}",
    { owner, ref: `heads/${branch}`, repo }
  );
  const ref = readPath({ keys: ["ref"], value: data });
  const sha = readPath({ keys: ["object", "sha"], value: data });
  const type = readPath({ keys: ["object", "type"], value: data });

  if (ref !== `refs/heads/${branch}` || type !== "commit") {
    throw new TypeError(`GitHub answered for another ref than ${branch}`);
  }

  return String(sha);
}

/**
 * Read a file at a commit or full ref through the contents API.
 *
 * - A folder answers with a list, so it throws, as no record is one.
 *
 * @returns the file, or `undefined` when nothing is at the path there.
 */
export async function readRepoFile(params: {
  /** The path, from the repo root. @example "docs/a.md" */
  path: string;

  /** The commit or full ref to read at. @example "refs/heads/main" */
  ref: string;

  /** The client and pull request. @example `{ octokit, target }` */
  session: Session;
}): Promise<RepoFile | undefined> {
  const { path, ref, session } = params;
  const { owner, repo } = session.target;
  let data: unknown;

  try {
    ({ data } = await session.octokit.request(
      "GET /repos/{owner}/{repo}/contents/{path}",
      { owner, path, ref, repo }
    ));
  } catch (error) {
    if (readPath({ keys: ["status"], value: error }) === NOT_FOUND) {
      return undefined;
    }

    throw error;
  }

  const content = readPath({ keys: ["content"], value: data });
  const encoding = readPath({ keys: ["encoding"], value: data });
  const sha = readPath({ keys: ["sha"], value: data });
  const type = readPath({ keys: ["type"], value: data });

  if (typeof sha !== "string" || typeof type !== "string") {
    throw new TypeError(`${path} is a folder, not a file`);
  }

  return {
    bytes:
      encoding === "base64" && typeof content === "string"
        ? Buffer.from(content, "base64")
        : undefined,
    sha,
    type,
  };
}

/**
 * Read a file's text, or say why it has none to read, as a clause that
 * follows its name.
 *
 * - GitHub answers a symlink to a file in the repo with the target's text
 *   under the link's own blob, so text that isn't its blob's is refused as
 *   a link's, as `okf verify` refuses a symlink.
 */
export function readRepoText(file: RepoFile | undefined): Outcome<string> {
  const refuse = (reason: string): Outcome<never> => ({
    isOk: false,
    reason,
  });

  if (file?.type !== "file") {
    return refuse("isn't a file");
  }

  if (file.bytes === undefined) {
    return refuse(OVER_LIMIT_REASON);
  }

  if (toGitBlobId(file.bytes) !== file.sha) {
    return refuse("is a symlink, or its text isn't its blob's");
  }

  return isUtf8(file.bytes)
    ? { isOk: true, value: file.bytes.toString("utf8") }
    : refuse("isn't valid UTF-8");
}

/**
 * The ID git gives a blob of these bytes: the SHA-1 of its header and
 * bytes, which GitHub's repos use.
 */
export function toGitBlobId(bytes: Uint8Array): string {
  return createHash("sha1")
    .update(`blob ${String(bytes.length)}\0`)
    .update(bytes)
    .digest("hex");
}
