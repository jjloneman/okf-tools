import { useOutput } from "#test/output";
import { BLOB, HEAD_COMMIT } from "#test/review";
import {
  API,
  type FakeAnswer,
  type FakeRequest,
  useReviewRun,
} from "#test/review-run";
import { fileAnswer } from "#test/sign-off";

/** The event of a pull request on a repo whose default branch is `main`. */
export type PullEvent = {
  /** The pull request. @example `{ head: { sha: "e8da…" }, number: 5 }` */
  pull_request: {
    /** Its head. @example `{ sha: "e8da…" }` */
    head: {
      /** Its commit. @example "e8da…" */
      sha: string;
    };

    /** Its number. @example 5 */
    number: number;
  };

  /** The repo. @example `{ default_branch: "main" }` */
  repository: {
    /** Its default branch. @example "main" */
    default_branch: string;
  };
};

/**
 * Keep the lines each run prints, emptied before each test, and run
 * `okf review-comments` against a fake GitHub.
 */
export function useSignOffRun(): {
  /** The error lines each run prints. @example ["No files changed."] */
  errors: string[];

  /** The info lines each run prints. @example ["Nothing to verify."] */
  infos: string[];

  /**
   * Run on the default event.
   *
   * @example `await runSignOff({ answers: [HEAD] })`
   */
  runSignOff: (params: {
    /** GitHub's answers, in order. @example `[HEAD]` */
    answers: FakeAnswer[];

    /** What the drafts file holds. @example `[DRAFT]` */
    drafts?: unknown;

    /** The event, when not the default. @example `{ push: {} }` */
    event?: unknown;
  }) => ReturnType<ReturnType<typeof useReviewRun>["runAgainst"]>;
} {
  const { errors, infos, output } = useOutput();
  const { runAgainst } = useReviewRun(output);

  return {
    errors,
    infos,
    runSignOff: (params) => runAgainst({ event: EVENT, ...params }),
  };
}

/** The event of a pull request on a repo whose default branch is `main`. */
export const EVENT: PullEvent = {
  pull_request: { head: { sha: HEAD_COMMIT }, number: 5 },
  repository: { default_branch: "main" },
};

/** The commit `main` is at. */
export const MAIN = "0f1e2d3c";

/** GitHub's answer for the ref of `main`. */
export const MAIN_REF: FakeAnswer = {
  body: { object: { sha: MAIN, type: "commit" }, ref: "refs/heads/main" },
};

/**
 * GitHub's answer for `okf.config.json` on `main`, which isn't there, read
 * just before `package.json`.
 */
export const NO_CONFIG_FILE: FakeAnswer = { status: 404 };

/** The route `okf.config.json` is read on `main` by. */
export const CONFIG_ROUTE: string =
  "GET /repos/acme/kb/contents/okf.config.json?ref=".concat(MAIN);

/** The pull request's files: the fabricated record, at its blob. */
export const FILES: FakeAnswer = { body: [{ filename: "kb/a.md", sha: BLOB }] };

/** GitHub's answer for the fabricated record at the head, with no title. */
export const UNTITLED: FakeAnswer = fileAnswer("---\ntype: Decision\n---\n");

/** The route the fabricated record is read at the head by, for its title. */
export const RECORD_ROUTE: string =
  "GET /repos/acme/kb/contents/kb%2Fa.md?ref=".concat(HEAD_COMMIT);

/** GitHub's answer for a status it took. */
export const STATUS: FakeAnswer = { body: {}, status: 201 };

/** The route a status on the head is posted to. */
export const STATUS_ROUTE: string = "POST /repos/acme/kb/statuses/".concat(
  HEAD_COMMIT
);

/** The line a comment gives to sign the fabricated record off. */
export const COMMAND = "/okf verify kb/a.md";

/** The line a comment gives to leave the fabricated record a draft. */
export const LEAVE_DRAFT = "/okf leave-draft kb/a.md";

/** A `package.json` naming the signers. */
export function packageJson(signers: unknown): FakeAnswer {
  return fileAnswer(JSON.stringify({ okf: { signers } }));
}

/**
 * The text of the comment a run posted or edited last, from the request
 * before the status's, or `""` when that request sent none.
 */
export function postedBody(requests: readonly FakeRequest[]): string {
  const body = requests.at(-2)?.body;

  return typeof body === "object" &&
    body !== null &&
    "body" in body &&
    typeof body.body === "string"
    ? body.body
    : "";
}

/** Each request as its method and path, from the API root. */
export function routes(requests: readonly FakeRequest[]): string[] {
  return requests.map(({ method, url }) => `${method} ${url.replace(API, "")}`);
}
