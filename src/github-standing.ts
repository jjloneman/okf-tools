/*
 * The GitHub calls that keep the dashboard's standing pull request, over
 * `@octokit/core`: its branch, a commit for it, and the pull request.
 *
 * - The commit is made through the git data API, then the branch is moved to
 *   it in one step: moving the branch to its base first, as
 *   `createCommitOnBranch` would need, leaves the pull request with nothing
 *   in it for a moment, and GitHub closes one like that.
 *
 * - It names no author, so GitHub makes it the app's own and signs it.
 *
 * - Each file keeps its mode, read at the commit it's built on, since a tree
 *   has to say one.
 */

import { Octokit } from "@octokit/core";

import type { Outcome } from "./outcome.ts";

import { attempt, type GitHubTarget } from "./github-client.ts";
import {
  type FileText,
  NOT_FOUND,
  readBranchCommit,
  type RepoSession,
} from "./github-contents.ts";
import { readPath } from "./json.ts";

/** Files to commit on top of a commit. */
export type FilesCommit = {
  /**
   * Each file's path from the repo root, and its whole new text.
   *
   * @example `[{ path: "docs/a.md", text: "---\nstatus: stable\n---\n" }]`
   */
  files: readonly FileText[];

  /** The commit message. @example "docs(kb): 📝 verify 1 decision record" */
  message: string;

  /** The commit it goes on top of. @example "4c2a9f0e8b1d…" */
  parent: string;
};

/** A pull request's title and text. */
export type PullText = {
  /** Its text. @example "Merging this verifies 2 records." */
  body: string;

  /** Its title. @example "docs(kb): 📝 verify 2 decision records" */
  title: string;
};

/** The calls that keep the standing pull request. */
export type StandingClient = {
  /** Close a pull request. @example `client.closePull(512)` */
  closePull: (number: number) => Promise<Outcome<void>>;

  /**
   * Make a commit no branch holds yet.
   *
   * @returns its ID.
   * @example `client.commitFiles({ files, message, parent })`
   */
  commitFiles: (commit: FilesCommit) => Promise<Outcome<string>>;

  /**
   * Open a pull request.
   *
   * @returns its number.
   * @example `client.createPull({ base: "main", branch, title, … })`
   */
  createPull: (pull: PullBranches & PullText) => Promise<Outcome<number>>;

  /**
   * Find the open pull request from a branch of this repo into another.
   *
   * @returns its number, or `undefined` when none is open.
   * @example `client.findOpenPull({ base: "main", branch })`
   */
  findOpenPull: (
    branches: PullBranches
  ) => Promise<Outcome<number | undefined>>;

  /**
   * Move a branch to a commit, whatever it held, or make it there.
   *
   * @example `client.moveBranch({ branch, commit, isNew: false })`
   */
  moveBranch: (move: BranchMove) => Promise<Outcome<void>>;

  /**
   * Read the commit a branch is at, or `undefined` when there's no such
   * branch.
   *
   * @example `client.readBranch("okf-sign-off/dashboard")`
   */
  readBranch: (branch: string) => Promise<Outcome<string | undefined>>;

  /**
   * Read each file a commit changes, against where it left another commit's
   * history.
   *
   * @returns each file's blob, by its path from the repo root.
   * @example `client.readChanges({ base: "4c2a…", commit: "9f3c…" })`
   */
  readChanges: (
    commits: CommitRange
  ) => Promise<Outcome<ReadonlyMap<string, string>>>;

  /**
   * Change a pull request's title and text.
   *
   * @example `client.updatePull({ body, number: 512, title })`
   */
  updatePull: (edit: PullEdit) => Promise<Outcome<void>>;
};

/** Where to move a branch. */
type BranchMove = {
  /** The branch. @example "okf-sign-off/dashboard" */
  branch: string;

  /** The commit it goes to. @example "9f3c2a1b…" */
  commit: string;

  /** Whether there's no such branch yet. @example false */
  isNew: boolean;
};

/** Two commits to compare. */
type CommitRange = {
  /** The commit to compare against. @example "4c2a9f0e8b1d…" */
  base: string;

  /** The commit that changes files. @example "9f3c2a1b…" */
  commit: string;
};

/** A pull request's branches. */
type PullBranches = {
  /** The branch it merges into. @example "main" */
  base: string;

  /** The branch it's from. @example "okf-sign-off/dashboard" */
  branch: string;
};

/** A change to a pull request's title and text. */
type PullEdit = {
  /** The pull request's number. @example 512 */
  number: number;
} & PullText;

/** The number base git writes a file's mode in. */
const OCTAL = 8;

/** Build the client for one repo's standing pull request. */
export function createStandingClient(
  target: Pick<GitHubTarget, "apiUrl" | "fetch" | "owner" | "repo" | "token">
): StandingClient {
  const { apiUrl, fetch, owner, repo, token } = target;
  const octokit = new Octokit({
    auth: token,
    baseUrl: apiUrl,
    request: { fetch },
  });
  const session: RepoSession = { octokit, target };

  return {
    closePull: (number) =>
      attempt(async () => {
        await octokit.request(
          "PATCH /repos/{owner}/{repo}/pulls/{pull_number}",
          {
            owner,
            pull_number: number,
            repo,
            state: "closed",
          }
        );
      }),
    commitFiles: (commit) => attempt(() => commitFiles({ commit, session })),
    createPull: ({ base, body, branch, title }) =>
      attempt(async () => {
        const { data } = await octokit.request(
          "POST /repos/{owner}/{repo}/pulls",
          { base, body, head: branch, owner, repo, title }
        );

        return data.number;
      }),
    findOpenPull: (branches) =>
      attempt(() => findOpenPull({ branches, session })),
    moveBranch: ({ branch, commit, isNew }) =>
      attempt(async () => {
        await (isNew
          ? octokit.request("POST /repos/{owner}/{repo}/git/refs", {
              owner,
              ref: `refs/heads/${branch}`,
              repo,
              sha: commit,
            })
          : octokit.request("PATCH /repos/{owner}/{repo}/git/refs/{ref}", {
              force: true,
              owner,
              ref: `heads/${branch}`,
              repo,
              sha: commit,
            }));
      }),
    readBranch: (branch) => attempt(() => readBranch({ branch, session })),
    readChanges: ({ base, commit }) =>
      attempt(async () => {
        const { data } = await octokit.request(
          "GET /repos/{owner}/{repo}/compare/{basehead}",
          { basehead: `${base}...${commit}`, owner, repo }
        );

        return new Map(
          (data.files ?? []).map(({ filename, sha }) => [filename, String(sha)])
        );
      }),
    updatePull: ({ body, number, title }) =>
      attempt(async () => {
        await octokit.request(
          "PATCH /repos/{owner}/{repo}/pulls/{pull_number}",
          {
            body,
            owner,
            pull_number: number,
            repo,
            title,
          }
        );
      }),
  };
}

/** The query for a commit's tree, and each file's mode there. */
function buildModesQuery(count: number): string {
  const indexes = Array.from({ length: count }, (_, index) => index);
  const declared = indexes.map((index) => `$p${index}: String!`).join(", ");
  const fields = indexes
    .map((index) => `f${index}: file(path: $p${index}) { mode }`)
    .join("\n        ");

  return `query FileModes($owner: String!, $name: String!, $oid: GitObjectID!, ${declared}) {
  repository(owner: $owner, name: $name) {
    object(oid: $oid) {
      ... on Commit {
        tree { oid }
        ${fields}
      }
    }
  }
}`;
}

/** Make a commit of whole files on top of another, on no branch. */
async function commitFiles(params: {
  /** The commit to make. @example `{ files: [], message: "…", parent }` */
  commit: FilesCommit;

  /** The client and repo. @example `{ octokit, target }` */
  session: RepoSession;
}): Promise<string> {
  const { commit, session } = params;
  const { files, message, parent } = commit;
  const { octokit } = session;
  const { owner, repo } = session.target;
  const answer = await octokit.graphql<unknown>(buildModesQuery(files.length), {
    ...Object.fromEntries(files.map(({ path }, index) => [`p${index}`, path])),
    name: repo,
    oid: parent,
    owner,
  });
  const object = readPath({ keys: ["repository", "object"], value: answer });
  const baseTree = readPath({ keys: ["tree", "oid"], value: object });

  if (typeof baseTree !== "string") {
    throw new TypeError(`GitHub answered without the tree of ${parent}`);
  }

  const tree = files.map(({ path, text }, index) => {
    const mode = readPath({ keys: [`f${index}`, "mode"], value: object });

    if (typeof mode !== "number") {
      throw new TypeError(`GitHub answered without the mode of ${path}`);
    }

    return {
      content: text,
      mode: mode.toString(OCTAL) as "100644" | "100755",
      path,
      type: "blob" as const,
    };
  });
  const { data: written } = await octokit.request(
    "POST /repos/{owner}/{repo}/git/trees",
    { base_tree: baseTree, owner, repo, tree }
  );
  const { data: made } = await octokit.request(
    "POST /repos/{owner}/{repo}/git/commits",
    { message, owner, parents: [parent], repo, tree: written.sha }
  );

  return made.sha;
}

/**
 * Find the open pull request from a branch of this repo into another; a
 * fork's branch of the same name isn't it.
 */
async function findOpenPull(params: {
  /** Its branches. @example `{ base: "main", branch: "okf-sign-off/…" }` */
  branches: PullBranches;

  /** The client and repo. @example `{ octokit, target }` */
  session: RepoSession;
}): Promise<number | undefined> {
  const { branches, session } = params;
  const { base, branch } = branches;
  const { owner, repo } = session.target;
  const { data } = await session.octokit.request(
    "GET /repos/{owner}/{repo}/pulls",
    { base, head: `${owner}:${branch}`, owner, repo, state: "open" }
  );

  return data.find(
    (pull) =>
      pull.base.ref === base &&
      pull.head.ref === branch &&
      // GitHub answers `null` for a deleted head repo.
      readPath({ keys: ["head", "repo", "full_name"], value: pull }) ===
        `${owner}/${repo}`
  )?.number;
}

/** Read the commit a branch is at, or nothing when there's no such branch. */
async function readBranch(params: {
  /** The branch. @example "okf-sign-off/dashboard" */
  branch: string;

  /** The client and repo. @example `{ octokit, target }` */
  session: RepoSession;
}): Promise<string | undefined> {
  try {
    return await readBranchCommit(params);
  } catch (error) {
    if (readPath({ keys: ["status"], value: error }) === NOT_FOUND) {
      return undefined;
    }

    throw error;
  }
}
