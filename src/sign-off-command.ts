/*
 * `okf sign-off`: sign a pull request's draft records off on behalf of the
 * person who asked, from a GitHub Actions run, and leave the commit for the
 * workflow to push.
 *
 * - The person is the event's `sender`, whom GitHub names, never text in the
 *   request; they need write access, and a line in `okf.signers` as the
 *   default branch holds it, which maps their login to the actor they sign
 *   as, so a pull request can't add its own author.
 *
 * - `sign-off-plan.ts` decides which records to sign; the sign-off itself is
 *   `okf verify --yes`, which commits and never pushes.
 *
 * - Only a `workflow_dispatch` run asks for a sign-off; any other event does
 *   nothing, and exits `0`. A re-run is refused, since it keeps the first
 *   run's sender whoever re-runs it.
 *
 * - A record is signed only from a comment the person could have read
 *   before they started the run, so a queued run can't sign one posted
 *   while it waited.
 */
import { appendFileSync } from "node:fs";
import path from "node:path";

import type { ExitCode } from "./exit-codes.ts";
import type { Fetch, GitHubClient } from "./github-client.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";
import type { RequestedPaths, SignOffPlan } from "./sign-off-plan.ts";

import { readActionsEvent, readActionsRepo } from "./actions-env.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { findRepoRoot, runGit } from "./git.ts";
import { createGitHubClient } from "./github-client.ts";
import { readPath } from "./json.ts";
import { describeError, toTerminalLine } from "./output.ts";
import { readReviewThread } from "./review-plan.ts";
import {
  checkHead,
  checkSigner,
  readCheckoutBlobs,
  setGitIdentity,
} from "./sign-off-checks.ts";
import {
  planSignOff,
  readRequestedPaths,
  wordSignOffComment,
} from "./sign-off-plan.ts";

/** Sign records off as an actor with `okf verify --yes`, which commits. */
export type Verify = (request: {
  /** Who signs. @example "human:jjloneman" */
  actor: string;

  /** The records, as absolute paths. @example ["/repo/docs/a.md"] */
  paths: readonly string[];
}) => Promise<ExitCode>;

/** What a run was asked, read from its event. */
type SignOffRequest = {
  /** The repo's default branch, which holds `okf.signers`. @example "main" */
  defaultBranch: string;

  /** Who asked, by login. @example "jjloneman" */
  login: string;

  /** The pull request's number. @example 147 */
  number: number;

  /** The records asked for. @example "all" */
  requested: RequestedPaths;

  /** The run's ID, whose creation is when the person asked. @example 7 */
  runId: number;
};

/** Sign off the records a person asked for, by the job's environment. */
export async function runSignOff(params: {
  /** Where it was run: the pull request's checkout. @example "/repo" */
  cwd: string;

  /**
   * The job's environment, for its token, the event, and `GITHUB_OUTPUT`.
   *
   * @example `process.env`
   */
  env: Readonly<Record<string, string | undefined>>;

  /** The `fetch` to call GitHub with. @example `globalThis.fetch` */
  fetch: Fetch;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** Sign records off. @example `({ actor, paths }) => runVerify(…)` */
  verify: Verify;
}): Promise<ExitCode> {
  const { cwd, env, fetch, output, verify } = params;
  const fail = (reason: string): ExitCode => {
    output.error(toTerminalLine(reason));

    return EXIT_CODES.failure;
  };

  if (env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    output.info(
      `Nothing to sign off for a ${env.GITHUB_EVENT_NAME ?? "missing"} event.`
    );

    return EXIT_CODES.ok;
  }

  const request = readRequest(env);

  if (!request.isOk) {
    return fail(request.reason);
  }

  const actionsRepo = readActionsRepo(env);

  if (!actionsRepo.isOk) {
    return fail(`${actionsRepo.reason}.`);
  }

  const repoRoot = findRepoRoot(cwd);

  if (!repoRoot.isOk) {
    return fail(repoRoot.reason);
  }

  const { defaultBranch, login, number, requested, runId } = request.value;
  const { owner, repo } = actionsRepo.value;
  const client = createGitHubClient({
    ...actionsRepo.value,
    commitId: "",
    fetch,
    number,
  });
  const refuse = async (reason: string): Promise<ExitCode> => {
    await postComment({
      body: wordSignOffComment({ login, outcome: reason }),
      client,
      output,
    });

    return fail(reason);
  };

  // Nothing is posted until the signer is checked, so no one else can make
  // the app comment on an issue or pull request.
  if (env.GITHUB_REF !== `refs/heads/${defaultBranch}`) {
    return fail(
      `This run started from ${env.GITHUB_REF ?? "no ref"}, whose copy of the workflow may not be ${defaultBranch}'s, so start it from ${defaultBranch}.`
    );
  }

  if (env.GITHUB_RUN_ATTEMPT !== "1") {
    return fail(
      "This is a re-run, which keeps the first run's sender whoever re-runs it, so start a new run instead."
    );
  }

  const signer = await checkSigner({
    client,
    defaultBranch,
    login,
    repoRoot: repoRoot.value,
  });

  if (!signer.isOk) {
    return fail(signer.reason);
  }

  const head = await checkHead({
    client,
    fullName: `${owner}/${repo}`,
    repoRoot: repoRoot.value,
  });

  if (!head.isOk) {
    return refuse(head.reason);
  }

  const askedAt = await client.readRunCreatedAt(runId);

  if (!askedAt.isOk) {
    return refuse(`Couldn't read when this run started: ${askedAt.reason}`);
  }

  const nodes = await client.readReviewThreads();

  if (!nodes.isOk) {
    return refuse(`Couldn't read the review threads: ${nodes.reason}`);
  }

  const threads = nodes.value.flatMap((node) => readReviewThread(node) ?? []);
  const files = readCheckoutBlobs({
    paths: [...new Set(threads.map((thread) => thread.path))],
    repoRoot: repoRoot.value,
  });

  if (!files.isOk) {
    return refuse(files.reason);
  }

  const plan = planSignOff({
    askedAt: askedAt.value,
    files: files.value,
    requested,
    threads,
  });

  if (plan.sign.length === 0 && plan.refused.length === 0) {
    return refuse(
      "The pull request has no open draft review comment, so there's nothing to sign off."
    );
  }

  const identity =
    plan.sign.length === 0
      ? { isOk: true as const, value: undefined }
      : await setGitIdentity({
          client,
          repoRoot: repoRoot.value,
          slug: env.OKF_APP_SLUG,
        });

  if (!identity.isOk) {
    return refuse(identity.reason);
  }

  const signed = await signRecords({
    actor: signer.value,
    head: head.value.sha,
    paths: plan.sign,
    repoRoot: repoRoot.value,
    verify,
  });

  if (!signed.isOk) {
    return refuse(signed.reason);
  }

  const refused = [...plan.refused, ...signed.value.refused];
  const written = writeOutputs({
    file: env.GITHUB_OUTPUT,
    outputs: {
      branch: head.value.branch,
      head: head.value.sha,
      signed: String(signed.value.sign.length),
    },
  });

  if (!written.isOk) {
    return refuse(written.reason);
  }

  output.info(
    `${String(signed.value.sign.length)} signed off as ${signer.value}, ${String(refused.length)} refused.`
  );

  if (refused.length > 0) {
    await postComment({
      body: wordSignOffComment({
        login,
        outcome: { refused, sign: signed.value.sign },
      }),
      client,
      output,
    });
  }

  return signed.value.sign.length > 0 ? EXIT_CODES.ok : EXIT_CODES.failure;
}

/** Post a comment on the pull request, printing why when GitHub refuses. */
async function postComment(params: {
  /** The comment. @example "**OKF sign-off for `jj`**: refused. …" */
  body: string;

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<void> {
  const { body, client, output } = params;
  const posted = await client.createPullComment(body);

  if (!posted.isOk) {
    output.error(
      toTerminalLine(`Couldn't comment on the pull request: ${posted.reason}`)
    );
  }
}

/** Read what a `workflow_dispatch` run was asked from its event and job. */
function readRequest(
  env: Readonly<Record<string, string | undefined>>
): Outcome<SignOffRequest> {
  const event = readActionsEvent(env);

  if (!event.isOk) {
    return event;
  }

  const defaultBranch = readPath({
    keys: ["repository", "default_branch"],
    value: event.value,
  });
  const login = readPath({ keys: ["sender", "login"], value: event.value });
  const number = Number(
    readPath({ keys: ["inputs", "pull-request"], value: event.value })
  );
  const paths = readPath({ keys: ["inputs", "paths"], value: event.value });
  const runId = Number(env.GITHUB_RUN_ID);

  if (
    typeof defaultBranch !== "string" ||
    typeof login !== "string" ||
    typeof paths !== "string" ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !Number.isSafeInteger(runId) ||
    runId < 1
  ) {
    return {
      isOk: false,
      reason:
        "The run needs a pull-request number, the paths to sign off or all, and GITHUB_RUN_ID.",
    };
  }

  const requested = readRequestedPaths(paths);

  return requested.isOk
    ? {
        isOk: true,
        value: {
          defaultBranch,
          login,
          number,
          requested: requested.value,
          runId,
        },
      }
    : requested;
}

/**
 * Sign records off with `okf verify --yes`, one at a time, so one it can't
 * load doesn't stop the rest, then read which it signed from the commits it
 * made, since it skips a record already signed off.
 *
 * @returns the records signed, from the repo root, sorted, and each it
 *   refused or skipped, with why.
 */
async function signRecords(params: {
  /** Who signs. @example "human:jjloneman" */
  actor: string;

  /** The commit the checkout was at before. @example "4c2a9f0e8b1d" */
  head: string;

  /** The records to sign, from the repo root. @example ["kb/a.md"] */
  paths: readonly string[];

  /** The checkout's root. @example "/repo" */
  repoRoot: string;

  /** Sign records off. @example `({ actor, paths }) => runVerify(…)` */
  verify: Verify;
}): Promise<Outcome<SignOffPlan>> {
  const { actor, head, paths, repoRoot, verify } = params;
  const failed = new Set<string>();

  if (paths.length === 0) {
    return { isOk: true, value: { refused: [], sign: [] } };
  }

  for (const record of paths) {
    const code = await verify({ actor, paths: [path.join(repoRoot, record)] });

    if (code === EXIT_CODES.failure) {
      failed.add(record);
    }
  }

  let changed: Set<string>;

  try {
    changed = new Set(
      runGit({
        args: ["diff", "--name-only", "-z", head, "HEAD"],
        repoRoot,
      }).split("\0")
    );
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't read what okf verify committed: ${describeError(error)}`,
    };
  }

  return {
    isOk: true,
    value: {
      refused: paths
        .filter((record) => !changed.has(record))
        .map((record) => ({
          path: record,
          reason: failed.has(record)
            ? "couldn't be signed off by okf verify; its run says why"
            : "was skipped by okf verify, as already signed off; its run says why",
        })),
      sign: paths.filter((record) => changed.has(record)),
    },
  };
}

/** Write the step's outputs for the workflow's next steps. */
function writeOutputs(params: {
  /** `GITHUB_OUTPUT`'s file, or nothing outside Actions. @example "/tmp/out" */
  file: string | undefined;

  /** The outputs. @example `{ branch: "main", signed: "1" }` */
  outputs: Readonly<Record<string, string>>;
}): Outcome<void> {
  const { file, outputs } = params;

  if (file === undefined || file === "") {
    return { isOk: true, value: undefined };
  }

  try {
    appendFileSync(
      file,
      Object.entries(outputs)
        .map(([name, value]) => `${name}=${value}\n`)
        .join("")
    );

    return { isOk: true, value: undefined };
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't write the outputs to GITHUB_OUTPUT: ${describeError(error)}`,
    };
  }
}
