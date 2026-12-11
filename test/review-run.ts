/*
 * A fake GitHub that answers `okf review-comments` request by request, and
 * a runner over it, for the tests of the command with and without
 * `--sign-off-comment`.
 *
 * - Call `useReviewRun` at the top level of a test file, after
 *   `useOutput()`, so each test gets a fresh scratch folder.
 */
import { DateTime } from "luxon";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";

import type { Fetch } from "../src/github-client.ts";
import type { Output } from "../src/output.ts";

import { runReviewComments } from "../src/review-comments.ts";
import { DRAFT, HEAD_COMMIT } from "./review.ts";

/** How the fake answers one request: a status and a body, or a throw. */
export type FakeAnswer =
  | {
      /** The body, as JSON unless a string. @example `{ data: {} }` */
      body?: unknown;

      /** The HTTP status. @example 200 */
      status?: number;
    }
  | Error;

/** One request the fake `fetch` received. */
export type FakeRequest = {
  /** Its JSON body, parsed. @example `{ body: "…" }` */
  body: unknown;

  /** Its method. @example "POST" */
  method: string;

  /** Its URL. @example "https://api.github.com/graphql" */
  url: string;
};

/** GitHub's REST API root. */
export const API = "https://api.github.com";

/** The pull request's answer, its head where the event says. */
export const HEAD: FakeAnswer = { body: { head: { sha: HEAD_COMMIT } } };

/** The REST path of the fabricated pull request's comments and files. */
export const PULLS = "https://api.github.com/repos/acme/kb/pulls";

/** The time a run checks at, unless a test gives another. */
export const NOW: DateTime = DateTime.fromISO("2026-12-09T18:04:00Z", {
  zone: "utc",
});

/** A GraphQL answer holding one page of review threads. */
export function threadsPage(params: {
  /** The next page's cursor, when there is one. @example "c1" */
  cursor?: string;

  /** The page's thread nodes. @example `[reviewThreadNode({})]` */
  nodes: unknown[];
}): FakeAnswer {
  return {
    body: {
      data: {
        repository: {
          pullRequest: {
            reviewThreads: {
              nodes: params.nodes,
              pageInfo: {
                endCursor: params.cursor ?? null,
                hasNextPage: params.cursor !== undefined,
              },
            },
          },
        },
      },
    },
  };
}

/**
 * Give each test in the calling file a scratch folder, and a runner that
 * runs `okf review-comments` against a fake GitHub, which answers each
 * request in turn from a list, and returns the requests.
 */
export function useReviewRun(output: Output): {
  /** The current test's scratch folder. @example `folder()` */
  folder: () => string;

  /** Run the command. @example `await runAgainst({ answers: [HEAD] })` */
  runAgainst: (params: {
    /** GitHub's answers, in the order it gets the requests. @example `[HEAD]` */
    answers: FakeAnswer[];

    /** Whether `--thread-replies` is on. @example true */
    canReplyInThread?: boolean;

    /** What the drafts file holds. @example `[DRAFT]` */
    drafts?: unknown;

    /** The job's environment, over a token and repo. @example `{}` */
    env?: Record<string, string | undefined>;

    /** The event the run is for. @example `{ push: {} }` */
    event?: unknown;

    /** Whether `--sign-off-checkbox` is on. @example true */
    hasCheckbox?: boolean;

    /** Whether `--sign-off-comment` is on. @example true */
    isSignOffComment?: boolean;
  }) => Promise<{
    /** The exit code the run returned. @example 0 */
    code: number;

    /** The requests the fake GitHub received. @example [] */
    requests: FakeRequest[];
  }>;
} {
  let folder = "";

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), "okf-review-"));
  });

  afterEach(() => {
    rmSync(folder, { force: true, recursive: true });
  });

  return {
    folder: () => folder,
    runAgainst: async (params) => {
      const {
        answers,
        canReplyInThread = false,
        drafts = [DRAFT],
        event = { pull_request: { head: { sha: HEAD_COMMIT }, number: 5 } },
        hasCheckbox = false,
        isSignOffComment = false,
      } = params;
      const draftsFile = path.join(folder, "drafts.json");
      const eventFile = path.join(folder, "event.json");
      const queue = [...answers];
      const requests: FakeRequest[] = [];

      writeFileSync(draftsFile, JSON.stringify(drafts));
      writeFileSync(eventFile, JSON.stringify(event));

      const fetch: Fetch = (input, init) => {
        const body = init?.body;

        requests.push({
          body: typeof body === "string" ? (JSON.parse(body) as unknown) : body,
          method: init?.method ?? "GET",
          url: input instanceof Request ? input.url : String(input),
        });

        const answer = queue.shift() ?? { status: 500 };

        if (answer instanceof Error) {
          return Promise.reject(answer);
        }

        const { body: answerBody, status = 200 } = answer;

        return Promise.resolve(
          new Response(
            typeof answerBody === "string" || answerBody === undefined
              ? (answerBody ?? "")
              : JSON.stringify(answerBody),
            { headers: { "content-type": "application/json" }, status }
          )
        );
      };
      const code = await runReviewComments({
        canReplyInThread,
        draftsFile,
        env: {
          GITHUB_EVENT_PATH: eventFile,
          GITHUB_REPOSITORY: "acme/kb",
          GITHUB_TOKEN: "t",
          ...params.env,
        },
        fetch,
        hasCheckbox,
        isSignOffComment,
        now: NOW,
        output,
      });

      return { code, requests };
    },
  };
}
