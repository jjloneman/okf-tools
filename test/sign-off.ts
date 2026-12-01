/*
 * A fake GitHub and a scratch pull request checkout for `okf sign-off`'s
 * tests, imported as `#test/sign-off`.
 *
 * - The fake answers by route, over defaults for a signer with write
 *   access, an open pull request at the checkout's head, a run started
 *   after every comment, a current draft thread on `kb/a.md`, and an
 *   outdated one on `kb/b.md`; both records are committed on `main`.
 *
 * - `verify` is faked: it commits a change to each record it's given, so
 *   the run reads what it signed from the commit, as with the real one.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";

import type { ExitCode } from "../src/exit-codes.ts";
import type { Fetch } from "../src/github-client.ts";
import type { Output } from "../src/output.ts";
import type { TestRepo } from "./repo.ts";

import { EXIT_CODES } from "../src/exit-codes.ts";
import { readPath } from "../src/json.ts";
import { runSignOff } from "../src/sign-off-command.ts";
import { useTestRepo } from "./repo.ts";

/** How the fake answers one route: a status and a body, or a throw. */
export type FakeAnswer =
  | {
      /** The body, as JSON unless a string. @example `{ permission: "write" }` */
      body?: unknown;

      /** The HTTP status. @example 404 */
      status?: number;
    }
  | Error;

/** What a test passes to one run, each over the defaults. */
export type RunOptions = {
  /** The job's environment, over a dispatch run's. @example `{}` */
  env?: Record<string, string | undefined>;

  /** The event, over a dispatch for all of pull request 5. @example `{}` */
  event?: unknown;

  /** Answers by route, over the defaults. @example `{ [PULL]: { status: 404 } }` */
  routes?: Record<string, FakeAnswer>;

  /**
   * What the fake `verify` does: sign every record, sign only some, or
   * return a code without committing.
   *
   * @example `{ code: 2 }`
   */
  verify?: {
    /** The exit code it returns. @example 2 */
    code?: ExitCode;

    /**
     * Whether it leaves the checkout on a branch with no commit, so what it
     * committed can't be read.
     *
     * @example true
     */
    isOrphaning?: boolean;

    /** The records it commits, from the repo root; all when unset. @example [] */
    signs?: readonly string[];
  };
};

/** What a test reads after a run. */
export type SignOffHarness = {
  /**
   * A record's blob as `main` holds it.
   *
   * @example `HARNESS.blob("kb/a.md")`
   */
  blob: (record: string) => string;

  /** The comments the fake GitHub received. @example ["**OKF sign-off…"] */
  comments: string[];

  /** The run's error lines. @example ["jj has read access, …"] */
  errors: string[];

  /** A scratch folder for the event and outputs. @example "/tmp/okf-sign-off-x" */
  folder: string;

  /** The run's info lines. @example ["1 signed off as human:jj, 1 refused."] */
  infos: string[];

  /** The pull request's checkout. @example `createTestRepo()` */
  repo: TestRepo;

  /** Run `okf sign-off` against the fake GitHub. @example `run({})` */
  run: (options?: RunOptions) => Promise<ExitCode>;

  /** The record sets `verify` was asked to sign, from the repo root. @example [] */
  verifyCalls: string[][];
};

/** The route of the comment a refusal posts. */
export const COMMENTS = "POST /repos/acme/kb/issues/5/comments";

/** The route of the GraphQL API, which answers the review threads. */
export const GRAPHQL = "POST /graphql";

/** The route of the signer's access. */
export const PERMISSION = "GET /repos/acme/kb/collaborators/jj/permission";

/** The route of the pull request. */
export const PULL = "GET /repos/acme/kb/pulls/5";

/** The route of the run, for when it was created. */
export const RUN = "GET /repos/acme/kb/actions/runs/7";

/** A dispatch for all of pull request 5, from the signer `jj`. */
export const DISPATCH = {
  inputs: { paths: "all", "pull-request": "5" },
  repository: { default_branch: "main" },
  sender: { login: "jj" },
};

/** A thread node okf-check posted on a record, at a blob, at a time. */
export function threadNode(params: {
  /** The blob its marker names. @example "aaaa" */
  blob: string;

  /** When its comment was posted. @example "2026-11-30T10:00:00Z" */
  createdAt?: string;

  /** Who last edited its comment, if anyone. @example "ann" */
  editor?: null | string;

  /** When its comment was last edited, if ever. @example null */
  lastEditedAt?: null | string;

  /** The record its marker names. @example "kb/a.md" */
  path: string;

  /** The file GitHub has the thread on, when not the record. @example "kb/x.md" */
  threadPath?: string;
}): unknown {
  const {
    blob,
    createdAt = "2026-11-30T10:00:00Z",
    editor = null,
    lastEditedAt = null,
    threadPath = params.path,
  } = params;

  return {
    comments: {
      nodes: [
        {
          author: { login: "github-actions" },
          body: `Draft.\n\n<!-- okf-check: ${encodeURIComponent(params.path)} T001 ${blob} -->`,
          createdAt,
          databaseId: 1,
          editor: editor === null ? null : { login: editor },
          lastEditedAt,
        },
      ],
    },
    id: `T-${params.path}`,
    isResolved: false,
    path: threadPath,
  };
}

/** GitHub's answer for a page of review threads holding the given nodes. */
export function threadsAnswer(nodes: readonly unknown[]): unknown {
  return {
    data: {
      repository: {
        pullRequest: {
          reviewThreads: {
            nodes,
            pageInfo: { endCursor: null, hasNextPage: false },
          },
        },
      },
    },
  };
}

/**
 * Give each test in the calling file a fresh checkout whose `main` lists
 * `jj` in `okf.signers`, and a fresh fake GitHub, removed after it.
 */
export function useSignOff(): SignOffHarness {
  const { repo } = useTestRepo();
  const harness: SignOffHarness = {
    blob: (record) => repo.git("rev-parse", `main:${record}`).trim(),
    comments: [],
    errors: [],
    folder: "",
    infos: [],
    repo,
    run: (options = {}) => runAgainst({ harness, options }),
    verifyCalls: [],
  };

  beforeEach(() => {
    harness.comments = [];
    harness.errors = [];
    harness.folder = mkdtempSync(path.join(tmpdir(), "okf-sign-off-"));
    harness.infos = [];
    harness.verifyCalls = [];
    repo.write(
      "package.json",
      `${JSON.stringify({ okf: { signers: { JJ: "human:jj" } } })}\n`
    );
    repo.write("kb/a.md", "a\n");
    repo.write("kb/b.md", "b\n");
    repo.commitAll("signers and drafts");
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  });

  afterEach(() => {
    rmSync(harness.folder, { force: true, recursive: true });
  });

  return harness;
}

/** Answer a fake request from the routes, recording any comment. */
function answer(params: {
  /** The comments posted so far. @example [] */
  comments: string[];

  /** The request's body. @example `'{"body":"…"}'` */
  requestBody: unknown;

  /** The route, as `<method> <path>`. @example "GET /repos/acme/kb/pulls/5" */
  route: string;

  /** The answers by route. @example `{}` */
  routes: Readonly<Record<string, FakeAnswer>>;
}): Promise<Response> {
  const { comments, requestBody, route, routes } = params;

  if (route === COMMENTS && typeof requestBody === "string") {
    comments.push(
      String(readPath({ keys: ["body"], value: JSON.parse(requestBody) }))
    );
  }

  const found = routes[route] ?? { status: 404 };

  if (found instanceof Error) {
    return Promise.reject(found);
  }

  const { body = {}, status = 200 } = found;

  return Promise.resolve(
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      headers: { "content-type": "application/json" },
      status,
    })
  );
}

/** Run `okf sign-off` for one test, against the fake GitHub. */
async function runAgainst(params: {
  /** The test's harness, whose lines and calls it fills. @example `useSignOff()` */
  harness: SignOffHarness;

  /** What the test passes. @example `{}` */
  options: RunOptions;
}): Promise<ExitCode> {
  const { harness, options } = params;
  const { folder, repo } = harness;
  const eventFile = path.join(folder, "event.json");
  const head = repo.git("rev-parse", "main").trim();
  const routes: Record<string, FakeAnswer> = {
    [COMMENTS]: { status: 201 },
    [GRAPHQL]: {
      body: threadsAnswer([
        threadNode({ blob: harness.blob("kb/a.md"), path: "kb/a.md" }),
        threadNode({ blob: "eeee", path: "kb/b.md" }),
        {
          comments: {
            nodes: [
              { author: { login: "ann" }, body: "A note.", databaseId: 2 },
            ],
          },
          id: "T-note",
          isResolved: false,
        },
      ]),
    },
    [PERMISSION]: { body: { permission: "write" } },
    [PULL]: {
      body: {
        head: { ref: "topic", repo: { full_name: "acme/kb" }, sha: head },
        state: "open",
      },
    },
    [RUN]: { body: { created_at: "2026-11-30T12:00:00Z" } },
    ...options.routes,
  };

  writeFileSync(eventFile, JSON.stringify(options.event ?? DISPATCH));

  const fetch: Fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));

    return answer({
      comments: harness.comments,
      requestBody: init?.body,
      route: `${init?.method ?? "GET"} ${url.pathname}`,
      routes,
    });
  };
  const output: Output = {
    data: () => undefined,
    error: (message) => harness.errors.push(message),
    info: (message) => harness.infos.push(message),
  };

  return runSignOff({
    cwd: repo.root,
    env: {
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_EVENT_PATH: eventFile,
      GITHUB_REF: "refs/heads/main",
      GITHUB_REPOSITORY: "acme/kb",
      GITHUB_RUN_ATTEMPT: "1",
      GITHUB_RUN_ID: "7",
      GITHUB_TOKEN: "t",
      ...options.env,
    },
    fetch,
    output,
    verify: (request) => {
      const records = request.paths.map((record) =>
        path.relative(repo.root, record)
      );
      const signs = (options.verify?.signs ?? records).filter((record) =>
        records.includes(record)
      );

      harness.verifyCalls.push(records);

      for (const record of signs) {
        repo.write(record, `signed ${record}\n`);
      }

      if (signs.length > 0) {
        repo.commitAll("verify");
      }

      if (options.verify?.isOrphaning === true) {
        repo.git("checkout", "--quiet", "--orphan", "gone");
      }

      return Promise.resolve(options.verify?.code ?? EXIT_CODES.ok);
    },
  });
}
