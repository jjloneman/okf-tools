/*
 * `okf sign-off`: sign a pull request's draft records off on behalf of the
 * person who asked, from a GitHub Actions run, through GitHub's API, with
 * no checkout.
 *
 * - The person is the event's `sender`, whom GitHub names, never text in the
 *   request; they need write access, and a line in `okf.signers` as the
 *   default branch holds it, which maps their login to the actor they
 *   sign as, so a pull request can't add its own author.
 *
 * - `sign-off-plan.ts` decides which records to sign; `sign-off-records.ts`
 *   reads them at the head and signs them off in memory, as `okf verify`
 *   does; one `createCommitOnBranch` commits them, only while the branch is
 *   still at that head.
 *
 * - Only a `workflow_dispatch` run asks for a sign-off; any other event does
 *   nothing, and exits `0`. A re-run is refused, since it keeps the first
 *   run's sender whoever re-runs it.
 *
 * - A record is signed only from a comment the person could have read
 *   before they started the run, so a queued run can't sign one posted
 *   while it waited.
 */
import type { ExitCode } from "./exit-codes.ts";
import type { Fetch, GitHubClient } from "./github-client.ts";
import type { RepoFile } from "./github-contents.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";
import type { CheckedHead } from "./sign-off-checks.ts";
import type { RequestedPaths } from "./sign-off-plan.ts";
import type { SignedRecords, SignOffConfig } from "./sign-off-records.ts";

import { readActionsEvent, readActionsRepo } from "./actions-env.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { createGitHubClient } from "./github-client.ts";
import { readPath } from "./json.ts";
import { describeError, toTerminalLine } from "./output.ts";
import { currentTimestamp } from "./records.ts";
import { formatOwnText, readReviewThread } from "./review-plan.ts";
import { checkHead, checkSigner } from "./sign-off-checks.ts";
import {
  listCandidates,
  planSignOff,
  readRequestedPaths,
  wordSignOffComment,
} from "./sign-off-plan.ts";
import {
  readRecordFiles,
  readSignOffConfig,
  signRecords,
} from "./sign-off-records.ts";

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
  /**
   * The job's environment, for its token and the event.
   *
   * @example `process.env`
   */
  env: Readonly<Record<string, string | undefined>>;

  /** The `fetch` to call GitHub with. @example `globalThis.fetch` */
  fetch: Fetch;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<ExitCode> {
  const { env, fetch, output } = params;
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

  // Independent reads, so they run together; each is judged in turn below.
  const [signer, pull, askedAt, nodes] = await Promise.all([
    checkSigner({ client, defaultBranch, login }),
    client.readPullHead(),
    client.readRunCreatedAt(runId),
    client.readReviewThreads(),
  ]);

  if (!signer.isOk) {
    return fail(signer.reason);
  }

  const head = checkHead({ fullName: `${owner}/${repo}`, head: pull });

  if (!head.isOk) {
    return refuse(head.reason);
  }

  if (!askedAt.isOk) {
    return refuse(`Couldn't read when this run started: ${askedAt.reason}`);
  }

  if (!nodes.isOk) {
    return refuse(`Couldn't read the review threads: ${nodes.reason}`);
  }

  const threads = nodes.value.flatMap((node) => readReviewThread(node) ?? []);

  const candidates = listCandidates({ requested, threads });

  /*
   * Only what a sign-off could need is read, at the same head.
   *
   * - Only the records the plan could sign, so a pull request with many
   *   threads costs no more reads than the records asked for.
   *
   * - The config only when there's a record to read, alongside them; it's
   *   awaited only when there's one to sign.
   */
  const config: Promise<Outcome<SignOffConfig>> =
    candidates.length === 0
      ? Promise.resolve({ isOk: false, reason: "There's nothing to sign." })
      : readSignOffConfig({ client, ref: head.value.sha });
  const { failed, files } = await readRecordFiles({
    client,
    paths: candidates,
    ref: head.value.sha,
  });
  const plan = planSignOff({
    askedAt: askedAt.value,
    files: new Map([...files].map(([filePath, file]) => [filePath, file.sha])),
    requested,
    threads,
    unread: new Map(failed.map(({ path, reason }) => [path, reason])),
  });

  if (plan.sign.length === 0 && plan.refused.length === 0) {
    return refuse(
      "The pull request has no open draft review comment, so there's nothing to sign off."
    );
  }

  const signed = await signPlanned({
    actor: signer.value,
    client,
    config,
    files,
    head: head.value,
    paths: plan.sign,
  });

  // The records refused already are listed too, so a run that fails at the
  // commit still says what else needs doing.
  if (!signed.isOk) {
    if (plan.refused.length === 0) {
      return refuse(signed.reason);
    }

    await postComment({
      body: wordSignOffComment({
        login,
        outcome: {
          failure: signed.reason,
          refused: plan.refused,
          signed: undefined,
        },
      }),
      client,
      output,
    });

    return fail(signed.reason);
  }

  const { commit, records } = signed.value;
  const sign = records.files.map((file) => file.path);
  const refused = [...plan.refused, ...records.refused];

  output.info(
    `${String(sign.length)} signed off as ${signer.value}${commit === undefined ? "" : ` in ${commit}`}, ${String(refused.length)} refused.`
  );

  if (refused.length > 0) {
    await postComment({
      body: wordSignOffComment({
        login,
        outcome: {
          refused,
          signed: commit === undefined ? undefined : { commit, paths: sign },
        },
      }),
      client,
      output,
    });
  }

  return sign.length > 0 ? EXIT_CODES.ok : EXIT_CODES.failure;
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
 * Sign the planned records off in memory, then commit them in one commit
 * on the pull request's branch, only while it's still at the head the run
 * read them at.
 *
 * @returns the records signed and refused, and the commit, if any.
 */
async function signPlanned(params: {
  /** Who signs. @example "human:jjloneman" */
  actor: string;

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** The config as the head holds it, once read. @example `readConfig()` */
  config: Promise<Outcome<SignOffConfig>>;

  /**
   * The records as the head holds them.
   *
   * @example `new Map([["kb/a.md", { bytes, sha: "78981922", type: "file" }]])`
   */
  files: ReadonlyMap<string, RepoFile>;

  /** The head the records were read at. @example `{ branch: "topic", sha }` */
  head: CheckedHead;

  /** The records to sign, from the repo root. @example ["kb/a.md"] */
  paths: readonly string[];
}): Promise<
  Outcome<{
    /** The new commit, or `undefined` with nothing signed. @example "9f3c" */
    commit: string | undefined;

    /** What was signed and refused. @example `{ files: [], … }` */
    records: SignedRecords;
  }>
> {
  const { actor, client, config, files, head, paths } = params;

  if (paths.length === 0) {
    return {
      isOk: true,
      value: {
        commit: undefined,
        records: { files: [], message: undefined, refused: [] },
      },
    };
  }

  const read = await config;

  if (!read.isOk) {
    return read;
  }

  let records: SignedRecords;

  // Each refusal it knows of is a result, so this only catches the unknown,
  // such as a glob picomatch won't compile, which would end the run unsaid.
  try {
    records = signRecords({
      actor,
      at: currentTimestamp(),
      config: read.value,
      files,
      paths,
    });
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't sign the records off: ${formatOwnText(describeError(error))}`,
    };
  }

  if (records.message === undefined) {
    return { isOk: true, value: { commit: undefined, records } };
  }

  const commit = await client.createCommit({
    branch: head.branch,
    expectedHeadOid: head.sha,
    files: records.files,
    message: records.message,
  });

  return commit.isOk
    ? { isOk: true, value: { commit: commit.value, records } }
    : {
        isOk: false,
        reason: `Couldn't commit the sign-off to ${formatOwnText(head.branch)} over ${head.sha}: ${formatOwnText(commit.reason)}. If the branch moved on, start a new run once the OKF check on its latest commit has run.`,
      };
}
