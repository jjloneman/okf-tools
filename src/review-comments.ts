/*
 * `okf review-comments`: post each draft's `T001` finding, from
 * `okf check --review-file`, as a file-level review comment on the pull
 * request a GitHub Actions run is for, which the owner resolves to
 * acknowledge that the record merges as a draft.
 *
 * - `review-plan.ts` decides what to post, edit, or resolve, and
 *   `github-client.ts` makes the calls.
 *
 * - A comment it can't post, a draft outside the pull request's diff, and
 *   every draft when the pull request can't be read, print as annotations
 *   instead, so no draft goes unreported. Only a drafts file it can't read
 *   fails the run.
 *
 * - With `--sign-off-comment`, it reads `okf.signers` from the default
 *   branch, gives each thread the `/okf verify` and `/okf leave-draft`
 *   lines when it names anyone,
 *   then keeps one comment on the conversation listing the drafts, which
 *   `sign-off-comment.ts` plans. `--thread-replies` has each thread offer
 *   a reply with the command too.
 */
import type { DateTime } from "luxon";

import { readFileSync } from "node:fs";

import type {
  CheckFinding,
  CheckSeverity,
  FindingSource,
} from "./check-engine.ts";
import type { ChangedFiles } from "./github-files.ts";
import type { Outcome } from "./outcome.ts";

import { readActionsEvent, readActionsRepo } from "./actions-env.ts";
import { formatAnnotation } from "./check.ts";
import { listSigners } from "./config.ts";
import { readDraftFacts } from "./draft-facts.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import {
  createGitHubClient,
  type Fetch,
  type GitHubClient,
  type GitHubTarget,
} from "./github-client.ts";
import { readRepoText } from "./github-contents.ts";
import { readArray, readPath } from "./json.ts";
import { describeError, type Output, toTerminalLine } from "./output.ts";
import {
  planReviewComments,
  readReviewThread,
  type ReviewAction,
  type ReviewThread,
} from "./review-plan.ts";
import {
  findSignOffComment,
  planSignOffComment,
  settleThreads,
} from "./sign-off-comment.ts";
import { formatThreadCommands } from "./sign-off-request.ts";

/** How the summary words each kind of action, in the order it lists them. */
const ACTION_VERBS: readonly {
  /** The kind of action. @example "create" */
  kind: ReviewAction["kind"];

  /** What the summary says was done. @example "posted" */
  verb: string;
}[] = [
  { kind: "create", verb: "posted" },
  { kind: "update", verb: "edited" },
  { kind: "resolve", verb: "resolved" },
  { kind: "annotate", verb: "annotated" },
];

/** The pull request a run is for, and how to reach GitHub. */
type ReviewTarget = {
  /**
   * The repo's default branch, which holds `okf.signers`, or `undefined`
   * when the event doesn't name it.
   *
   * @example "main"
   */
  defaultBranch: string | undefined;

  /**
   * The pull request's page.
   *
   * @example "https://github.com/jjloneman/okf-tools/pull/162"
   */
  pullUrl: string;
} & GitHubTarget;

/** The severities a drafts file may name. */
const SEVERITIES: readonly CheckSeverity[] = ["error", "info", "warning"];

/**
 * Run `okf review-comments`: read the drafts, then post, edit and resolve
 * their review comments, or annotate them where it can't.
 */
export async function runReviewComments(params: {
  /**
   * Whether each thread offers a reply too, from `--thread-replies`, which
   * only words the threads under `isSignOffComment`.
   *
   * @example true
   */
  canReplyInThread: boolean;

  /**
   * The file `okf check --review-file` wrote.
   *
   * @example "/tmp/okf-drafts.json"
   */
  draftsFile: string;

  /**
   * The job's environment, for its token and the pull request's event.
   *
   * @example `process.env`
   */
  env: Readonly<Record<string, string | undefined>>;

  /** The `fetch` to call GitHub with. @example `globalThis.fetch` */
  fetch: Fetch;

  /**
   * Whether to keep the sign-off comment on the conversation, and give
   * each thread the `/okf verify` and `/okf leave-draft` lines.
   *
   * @example true
   */
  isSignOffComment: boolean;

  /** When the run checks, in UTC. @example `DateTime.utc()` */
  now: DateTime;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<ExitCode> {
  const {
    canReplyInThread,
    draftsFile,
    env,
    fetch,
    isSignOffComment,
    now,
    output,
  } = params;
  const drafts = readDraftsFile(draftsFile);

  if (!drafts.isOk) {
    output.error(toTerminalLine(drafts.reason));

    return EXIT_CODES.failure;
  }

  const annotateAll = (reason: string): ExitCode => {
    output.error(
      toTerminalLine(`${reason}; each draft is an annotation instead.`)
    );

    for (const finding of drafts.value) {
      output.data(formatAnnotation(finding));
    }

    return EXIT_CODES.ok;
  };

  const target = readGitHubTarget({ env, fetch });

  if (!target.isOk) {
    return annotateAll(target.reason);
  }

  const client = createGitHubClient(target.value);

  // A newer push's run posts its own drafts; this one's could tag a comment
  // with a blob its check never saw.
  const head = await client.readPullHead();

  if (!head.isOk) {
    return annotateAll(head.reason);
  }

  if (head.value.sha !== target.value.commitId) {
    return annotateAll(
      `The pull request's head moved on from ${target.value.commitId}, so a newer run posts its drafts`
    );
  }

  const nodes = await client.readReviewThreads();

  if (!nodes.isOk) {
    return annotateAll(nodes.reason);
  }

  const files = await client.listFiles();

  if (!files.isOk) {
    return annotateAll(files.reason);
  }

  const signers: Outcome<string[]> = isSignOffComment
    ? await readSigners({ client, defaultBranch: target.value.defaultBranch })
    : { isOk: true, value: [] };

  if (!signers.isOk) {
    output.error(
      toTerminalLine(
        `Couldn't read okf.signers, so each review comment keeps its steps, and the sign-off comment gives okf verify alone: ${signers.reason}`
      )
    );
  }

  const threads = nodes.value.flatMap((node) => readReviewThread(node) ?? []);
  const actions = planReviewComments({
    commandFor:
      signers.isOk && signers.value.length > 0
        ? (path) => formatThreadCommands({ canReply: canReplyInThread, path })
        : undefined,
    commitId: target.value.commitId,
    drafts: drafts.value,
    files: files.value.blobs,
    pullUrl: target.value.pullUrl,
    shouldKeepText: !signers.isOk,
    threads,
  });
  const done: ReviewAction[] = [];

  for (const action of actions) {
    if (await applyAction({ action, client, output })) {
      done.push(action);
    }
  }

  const counts = ACTION_VERBS.map(
    ({ kind, verb }) => `${countActions({ actions, kind })} ${verb}`
  );

  output.info(`${counts.join(", ")}.`);

  if (isSignOffComment) {
    await writeSignOffComment({
      client,
      drafts: drafts.value,
      files: files.value,
      now,
      output,
      signers: signers.isOk ? signers.value : [],
      target: target.value,
      threads: settleThreads({ actions: done, threads }),
    });
  }

  return EXIT_CODES.ok;
}

/**
 * Carry out one action, annotating the draft when GitHub refuses it.
 *
 * @returns whether GitHub took it, so the sign-off comment sees the threads
 * as they now stand.
 */
async function applyAction(params: {
  /** What to do. @example `{ finding, kind: "annotate" }` */
  action: ReviewAction;

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<boolean> {
  const { action, client, output } = params;

  if (action.kind === "annotate") {
    output.data(formatAnnotation(action.finding));

    return false;
  }

  if (action.kind === "resolve") {
    const edited = await client.updateComment(action);
    const resolved = edited.isOk
      ? await client.resolveThread(action.threadId)
      : edited;

    if (!resolved.isOk) {
      output.error(
        toTerminalLine(
          `Couldn't resolve the review thread on ${action.path}: ${resolved.reason}`
        )
      );
    }

    return resolved.isOk;
  }

  const outcome = await (action.kind === "create"
    ? client.createFileComment({
        body: action.body,
        path: action.finding.path,
      })
    : client.updateComment(action));

  if (outcome.isOk) {
    return true;
  }

  output.error(
    toTerminalLine(
      `Couldn't post a review comment on ${action.finding.path}, so it's an annotation instead: ${outcome.reason}`
    )
  );

  output.data(formatAnnotation(action.finding));

  return false;
}

/** Count the actions of one kind. */
function countActions(params: {
  /** The run's actions. @example `[{ finding, kind: "annotate" }]` */
  actions: readonly ReviewAction[];

  /** The kind to count. @example "create" */
  kind: ReviewAction["kind"];
}): number {
  return params.actions.filter(({ kind }) => kind === params.kind).length;
}

/** Read and check the drafts `okf check --review-file` wrote. */
function readDraftsFile(draftsFile: string): Outcome<CheckFinding[]> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(readFileSync(draftsFile, "utf8"));
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read ${draftsFile}: ${describeError(error)}`,
    };
  }

  const items: unknown[] = Array.isArray(parsed) ? parsed : [undefined];
  const drafts = items.map(readFinding);

  return drafts.every((draft) => draft !== undefined)
    ? { isOk: true, value: drafts }
    : {
        isOk: false,
        reason: `${draftsFile} isn't a list of findings, as okf check --review-file writes.`,
      };
}

/** Read one finding from a drafts file, or nothing when it isn't one. */
function readFinding(value: unknown): CheckFinding | undefined {
  const code = readPath({ keys: ["code"], value });
  const draft = readDraftFacts(readPath({ keys: ["draft"], value }));
  const line = readPath({ keys: ["line"], value });
  const message = readPath({ keys: ["message"], value });
  const path = readPath({ keys: ["path"], value });
  const rule = readPath({ keys: ["rule"], value });
  const severity = SEVERITIES.find(
    (known) => known === readPath({ keys: ["severity"], value })
  );
  const sources = readArray(readPath({ keys: ["sources"], value })).flatMap(
    readSource
  );

  return typeof code === "string" &&
    (line === null || typeof line === "number") &&
    typeof message === "string" &&
    typeof path === "string" &&
    typeof rule === "string" &&
    severity !== undefined
    ? {
        code,
        ...(draft === undefined ? {} : { draft }),
        line,
        message,
        path,
        rule,
        severity,
        ...(sources.length === 0 ? {} : { sources }),
      }
    : undefined;
}

/**
 * Read how to reach GitHub from the job's environment, and which pull
 * request the run is for from its event.
 */
function readGitHubTarget(params: {
  /** The job's environment. @example `process.env` */
  env: Readonly<Record<string, string | undefined>>;

  /** The `fetch` to call GitHub with. @example `globalThis.fetch` */
  fetch: Fetch;
}): Outcome<ReviewTarget> {
  const { env, fetch } = params;
  const serverUrl = (env.GITHUB_SERVER_URL ?? "").replace(/\/+$/u, "");
  const repo = readActionsRepo(env);

  if (!repo.isOk) {
    return repo;
  }

  const event = readActionsEvent(env);

  if (!event.isOk) {
    return event;
  }

  const commitId = readPath({
    keys: ["pull_request", "head", "sha"],
    value: event.value,
  });
  const number = readPath({
    keys: ["pull_request", "number"],
    value: event.value,
  });

  const defaultBranch = readPath({
    keys: ["repository", "default_branch"],
    value: event.value,
  });

  return typeof number === "number" && typeof commitId === "string"
    ? {
        isOk: true,
        value: {
          ...repo.value,
          commitId,
          defaultBranch:
            typeof defaultBranch === "string" ? defaultBranch : undefined,
          fetch,
          number,
          pullUrl: `${serverUrl === "" ? "https://github.com" : serverUrl}/${repo.value.owner}/${repo.value.repo}/pull/${String(number)}`,
        },
      }
    : { isOk: false, reason: "The run isn't for a pull request" };
}

/**
 * Read the logins `okf.signers` names on the default branch, never the pull
 * request's, so a pull request can't change who the comments name; none
 * when the branch has no `package.json`.
 */
async function readSigners(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** The default branch, if the event names it. @example "main" */
  defaultBranch: string | undefined;
}): Promise<Outcome<string[]>> {
  const { client, defaultBranch } = params;

  if (defaultBranch === undefined) {
    return { isOk: false, reason: "the event doesn't name the default branch" };
  }

  const commit = await client.readBranchCommit(defaultBranch);
  const file = commit.isOk
    ? await client.readFile({ path: "package.json", ref: commit.value })
    : commit;

  if (!file.isOk) {
    return file;
  }

  if (file.value === undefined) {
    return { isOk: true, value: [] };
  }

  const text = readRepoText(file.value);

  return text.isOk
    ? listSigners(text.value)
    : {
        isOk: false,
        reason: `package.json on ${defaultBranch} ${text.reason}`,
      };
}

/** Read one source of a finding, or nothing when it isn't one. */
function readSource(value: unknown): FindingSource[] {
  const path = readPath({ keys: ["path"], value });
  const resource = readPath({ keys: ["resource"], value });

  return typeof path === "string" && typeof resource === "string"
    ? [{ path, resource }]
    : [];
}

/**
 * Post or edit the sign-off comment, from the threads as the run left them,
 * or say why it couldn't; the drafts are already threads or annotations,
 * so nothing goes unreported.
 */
async function writeSignOffComment(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** The drafts `okf check` reported. @example `[{ code: "T001", … }]` */
  drafts: readonly CheckFinding[];

  /** The changed files. @example `{ blobs: new Map(), removed: new Set() }` */
  files: ChangedFiles;

  /** When the run checks, in UTC. @example `DateTime.utc()` */
  now: DateTime;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The logins in `okf.signers`. @example ["jjloneman"] */
  signers: readonly string[];

  /** The pull request. @example `{ commitId: "e8da…", number: 5, … }` */
  target: ReviewTarget;

  /**
   * The draft threads as the run left them.
   *
   * @example `[{ blob: "3b18e51…", code: "T001", … }]`
   */
  threads: readonly ReviewThread[];
}): Promise<void> {
  const { client, drafts, files, now, output, signers, target, threads } =
    params;
  const fail = (reason: string): void => {
    output.error(
      toTerminalLine(`Couldn't update the sign-off comment: ${reason}`)
    );
  };
  const comments = await client.listPullComments();

  if (!comments.isOk) {
    fail(comments.reason);

    return;
  }

  const action = planSignOffComment({
    commitId: target.commitId,
    drafts,
    existing: findSignOffComment(comments.value),
    files,
    now,
    pullUrl: target.pullUrl,
    signers,
    threads,
  });

  if (action.kind === "none") {
    return;
  }

  const outcome = await (action.kind === "create"
    ? client.createPullComment(action.body)
    : client.updatePullComment(action));

  if (!outcome.isOk) {
    fail(outcome.reason);

    return;
  }

  output.info(
    action.kind === "create"
      ? "Posted the sign-off comment."
      : "Edited the sign-off comment."
  );
}
