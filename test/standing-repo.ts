/*
 * The scratch repo's own git behind a fake GitHub, imported as
 * `#test/standing-repo`: the calls `okf sign-off --dashboard` makes with the
 * app's token, answered as GitHub answers them.
 *
 * - The pull requests are the one thing git doesn't hold, so they're a list
 *   the harness in `#test/standing` keeps.
 *
 * - A `git` call takes about 10 milliseconds, and far longer on a loaded
 *   machine, so an answer about many files makes a few calls, never one each.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { TestRepo } from "./repo.ts";

/** A pull request the fake keeps. */
export type FakePull = {
  /** The branch it merges into. @example "main" */
  base: string;

  /** Its text. @example "Merge this to finish verifying these 2 records" */
  body: string;

  /** The branch it's from. @example "okf-sign-off/dashboard" */
  head: string;

  /** The repo its branch is in. @example "o/r" */
  headRepo: string;

  /** Whether it's open. @example true */
  isOpen: boolean;

  /** Its number. @example 500 */
  number: number;

  /** Its title. @example "docs(decisions): 📝 verify 1 decision record" */
  title: string;
};

/** The first pull request's number, apart from any issue's. */
export const PULL_NUMBER = 500;

/** The repo's REST root. */
const ROOT = "/repos/o/r";

/** The route that lists pull requests, and opens one. */
export const PULLS_ROUTE = "/repos/o/r/pulls";

/** The statuses the fake answers with, beside 200. */
export const STATUS = { created: 201, forbidden: 403, missing: 404 };

/** What makes a commit. */
type CommitBody = {
  /** Its message. @example "docs: 📝 verify 1 decision record" */
  message: string;

  /** The commits before it. @example ["4c2a…"] */
  parents: string[];

  /** Its tree. @example "9f3c…" */
  tree: string;
};

/** A file or folder in a commit. */
type CommitEntry = {
  /** A file's bytes, or `undefined` for a folder. @example undefined */
  content: Buffer | undefined;

  /** Its mode, in git's octal. @example "100644" */
  mode: string;

  /** Its object. @example "9f3c…" */
  sha: string;
};

/** What opens or changes a pull request. */
type PullBody = Partial<
  Record<"base" | "body" | "head" | "state" | "title", string>
>;

/** What makes or moves a branch. */
type RefBody = {
  /** Whether it may lose commits. @example true */
  force: boolean;

  /** The branch's full name. @example "refs/heads/okf-sign-off/dashboard" */
  ref: string;

  /** The commit it goes to. @example "4c2a…" */
  sha: string;
};

/** What makes a tree. */
type TreeBody = {
  /** The tree it starts from. @example "9f3c…" */
  base_tree: string;

  /** The files it changes. @example [] */
  tree: {
    /** The file's text. @example "# A" */
    content: string;

    /** Its mode. @example "100644" */
    mode: string;

    /** Its path. @example "docs/a.md" */
    path: string;
  }[];
};

/**
 * What each commit read so far holds, by repo and commit, each read once
 * since a commit never changes.
 */
const COMMITS = new Map<string, ReadonlyMap<string, CommitEntry>>();

/** Answer with JSON. */
export function answer(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(Response.json(body, { status }));
}

/** Answer a call the app's token makes, from the scratch repo. */
export function answerRepo(params: {
  /** What was sent. @example `{ sha: "4c2a…" }` */
  body: unknown;

  /** Each person's access. @example `new Map([["jj", "admin"]])` */
  permissions: ReadonlyMap<string, string>;

  /** The pull requests. @example [] */
  pulls: FakePull[];

  /** The GraphQL query, if it's one. @example "query ObjectIds…" */
  query: string | undefined;

  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;

  /** The route or the query's name. @example "GET /repos/o/r/pulls" */
  route: string;

  /** The URL asked for. @example `new URL("https://api.github.com/…")` */
  url: URL;
}): Promise<Response> {
  const { body, permissions, pulls, query, repo, route, url } = params;
  const tail = (prefix: string): string =>
    decodeURIComponent(url.pathname.slice(`${ROOT}/${prefix}/`.length));

  if (query !== undefined) {
    const { variables } = body as {
      /** The query's variables. @example `{ e0: "4c2a…:a.md" }` */
      variables: Record<string, string>;
    };

    return answer({
      data: {
        repository:
          route === "FileModes"
            ? { object: readModes({ repo, variables }) }
            : readObjects({ repo, variables }),
      },
    });
  }

  if (route.startsWith(`GET ${ROOT}/git/ref/`)) {
    const name = tail("git/ref");
    const sha = tryGit(repo, "rev-parse", "--verify", `refs/${name}`);

    return sha === undefined
      ? answer({ message: "Not Found" }, STATUS.missing)
      : answer({ object: { sha, type: "commit" }, ref: `refs/${name}` });
  }

  if (route.startsWith(`GET ${ROOT}/contents/`)) {
    const name = tail("contents");
    const ref = url.searchParams.get("ref") ?? "";
    const entry = readCommit({ ref, repo })?.get(name);

    if (entry === undefined) {
      return answer({ message: "Not Found" }, STATUS.missing);
    }

    if (entry.content === undefined) {
      throw new Error(`The fake has no answer for the folder ${name}`);
    }

    return answer({
      content: entry.content.toString("base64"),
      encoding: "base64",
      sha: entry.sha,
      type: "file",
    });
  }

  if (route.startsWith(`GET ${ROOT}/collaborators/`)) {
    const login = tail("collaborators").replace("/permission", "");

    return answer({ permission: permissions.get(login) ?? "read" });
  }

  if (route.startsWith(`GET ${ROOT}/compare/`)) {
    const files = repo
      .git("diff", "--raw", "--no-abbrev", "--no-renames", tail("compare"))
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [fields = "", filename] = line.split("\t");

        return { filename, sha: fields.split(" ")[3] };
      });

    return answer({ files });
  }

  if (route === `POST ${ROOT}/git/trees`) {
    return answer(
      { sha: writeTree({ body: body as TreeBody, repo }) },
      STATUS.created
    );
  }

  if (route === `POST ${ROOT}/git/commits`) {
    const { message, parents, tree } = body as CommitBody;
    const sha = repo
      .git("commit-tree", tree, "-p", String(parents[0]), "-m", message)
      .trim();

    return answer({ sha }, STATUS.created);
  }

  if (route === `POST ${ROOT}/git/refs`) {
    const { ref, sha } = body as RefBody;

    repo.git("update-ref", ref, sha, "");

    return answer({}, STATUS.created);
  }

  if (route.startsWith(`PATCH ${ROOT}/git/refs/`)) {
    const { force, sha } = body as RefBody;

    if (!force) {
      throw new Error("The branch is rebuilt, so only a forced move fits");
    }

    repo.git("update-ref", `refs/${tail("git/refs")}`, sha);

    return answer({});
  }

  if (route === `GET ${PULLS_ROUTE}`) {
    const { searchParams } = url;

    return answer(
      pulls
        .filter(
          ({ base, head, isOpen }) =>
            isOpen &&
            searchParams.get("state") === "open" &&
            searchParams.get("head") === `o:${head}` &&
            searchParams.get("base") === base
        )
        .map(({ base, head, headRepo, number }) => ({
          base: { ref: base },
          head: {
            ref: head,
            repo: headRepo === "" ? null : { full_name: headRepo },
          },
          number,
        }))
    );
  }

  const change = body as PullBody;

  if (route === `POST ${PULLS_ROUTE}`) {
    const number = PULL_NUMBER + pulls.length;

    pulls.push({
      base: change.base ?? "",
      body: change.body ?? "",
      head: change.head ?? "",
      headRepo: "o/r",
      isOpen: true,
      number,
      title: change.title ?? "",
    });

    return answer({ number }, STATUS.created);
  }

  const pull = pulls.find(({ number }) => number === Number(tail("pulls")));

  if (!route.startsWith("PATCH ") || pull === undefined) {
    throw new Error(`The fake has no answer for ${route}`);
  }

  pull.body = change.body ?? pull.body;
  pull.isOpen = change.state !== "closed" && pull.isOpen;
  pull.title = change.title ?? pull.title;

  return answer({});
}

/** Read a request's GraphQL query, if it has one. */
export function readQuery(body: unknown): string | undefined {
  return typeof body === "object" && body !== null && "query" in body
    ? String(body.query)
    : undefined;
}

/** Read files' bytes, by their objects. */
function readBlobs(params: {
  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;

  /** The files' objects. @example ["9f3c…"] */
  shas: readonly string[];
}): ReadonlyMap<string, Buffer> {
  const { repo, shas } = params;
  const printed = execFileSync("git", ["cat-file", "--batch"], {
    cwd: repo.root,
    input: shas.map((sha) => `${sha}\n`).join(""),

    // Node's default, 1 MiB, would cap a commit's files together.
    maxBuffer: Number.POSITIVE_INFINITY,
  });
  const blobs = new Map<string, Buffer>();
  let start = 0;

  // Each is `<sha> blob <size>`, then that many bytes and a line break.
  for (const sha of shas) {
    const end = printed.indexOf("\n", start);
    const header = printed.toString("utf8", start, end);
    const size = Number(header.slice(`${sha} blob `.length));

    if (!header.startsWith(`${sha} blob `)) {
      throw new Error(`git can't read ${sha}: ${header}`);
    }

    blobs.set(sha, printed.subarray(end + 1, end + 1 + size));
    start = end + 1 + size + 1;
  }

  return blobs;
}

/**
 * Read every file and folder a commit holds, by path, or give nothing when
 * the repo has no such commit.
 */
function readCommit(params: {
  /** The commit, or a name for it. @example "4c2a…" */
  ref: string;

  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;
}): ReadonlyMap<string, CommitEntry> | undefined {
  const { ref, repo } = params;
  const known = COMMITS.get(`${repo.root}:${ref}`);

  if (known !== undefined) {
    return known;
  }

  const commit = tryGit(repo, "rev-parse", "--verify", `${ref}^{commit}`);

  if (commit === undefined) {
    return undefined;
  }

  const listed = repo
    .git("ls-tree", "-r", "-t", "-z", commit)
    .split("\0")
    .filter((line) => line !== "")
    .map((line) => {
      const tab = line.indexOf("\t");
      const [mode = "", type = "", sha = ""] = line.slice(0, tab).split(" ");

      return { mode, path: line.slice(tab + 1), sha, type };
    });
  const blobs = readBlobs({
    repo,
    shas: listed.filter(({ type }) => type === "blob").map(({ sha }) => sha),
  });
  const entries = new Map(
    listed.map(({ mode, path: filePath, sha }) => [
      filePath,
      { content: blobs.get(sha), mode, sha },
    ])
  );

  COMMITS.set(`${repo.root}:${commit}`, entries);

  return entries;
}

/** Read each file's mode at a commit, as `Commit.file` gives it. */
function readModes(params: {
  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;

  /** The query's variables. @example `{ oid: "4c2a…", p0: "a.md" }` */
  variables: Readonly<Record<string, string>>;
}): unknown {
  const { repo, variables } = params;
  const { oid = "" } = variables;
  const entries = readCommit({ ref: oid, repo });

  return {
    tree: { oid: repo.git("rev-parse", `${oid}^{tree}`).trim() },
    ...Object.fromEntries(
      Object.entries(variables)
        .filter(([name]) => /^p\d+$/u.test(name))
        .map(([name, filePath]) => [
          name.replace("p", "f"),
          { mode: Number.parseInt(entries?.get(filePath)?.mode ?? "", 8) },
        ])
    ),
  };
}

/** Read the object each expression names, as `Repository.object` does. */
function readObjects(params: {
  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;

  /** The query's variables. @example `{ e0: "4c2a…:a.md" }` */
  variables: Readonly<Record<string, string>>;
}): unknown {
  const { repo, variables } = params;

  return Object.fromEntries(
    Object.entries(variables)
      .filter(([name]) => /^e\d+$/u.test(name))
      .map(([name, expression]) => {
        const oid = tryGit(repo, "rev-parse", "--verify", expression);

        return [name.replace("e", "o"), oid === undefined ? null : { oid }];
      })
  );
}

/** Run git, or give nothing when it fails. */
function tryGit(repo: TestRepo, ...args: string[]): string | undefined {
  try {
    return repo.git(...args).trim();
  } catch {
    return undefined;
  }
}

/** Write a tree over another in an index of its own, as the API does. */
function writeTree(params: {
  /** What was sent. @example `{ base_tree: "9f3c…", tree: [] }` */
  body: TreeBody;

  /** The scratch repo. @example `useTestRepo().repo` */
  repo: TestRepo;
}): string {
  const { body, repo } = params;
  const folder = mkdtempSync(path.join(tmpdir(), "okf-tree-"));
  const git = (args: readonly string[], input?: string): string =>
    execFileSync("git", args, {
      cwd: repo.root,
      encoding: "utf8",
      env: { ...process.env, GIT_INDEX_FILE: path.join(folder, "index") },
      input,
    }).trim();

  git(["read-tree", body.base_tree]);

  const texts = body.tree.map(({ content }, index) => {
    const textPath = path.join(folder, String(index));

    writeFileSync(textPath, content);

    return textPath;
  });
  const blobs = git(
    ["hash-object", "-w", "--no-filters", "--stdin-paths"],
    texts.map((textPath) => `${textPath}\n`).join("")
  ).split("\n");

  git([
    "update-index",
    ...body.tree.flatMap(({ mode, path: filePath }, index) => [
      "--cacheinfo",
      `${mode},${String(blobs[index])},${filePath}`,
    ]),
  ]);

  const tree = git(["write-tree"]);

  rmSync(folder, { recursive: true });

  return tree;
}
