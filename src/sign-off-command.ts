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
 * - A person asks with a `workflow_dispatch` run, or a `/okf verify` comment
 *   on the pull request's conversation, read by `sign-off-request.ts`; any
 *   other event or comment does nothing, and exits `0`. A re-run is
 *   refused, since it keeps the first run's sender whoever re-runs it.
 *
 * - A `/okf leave-draft` comment goes through the same checks, then to
 *   `leave-draft.ts`, which resolves the records' threads instead.
 *
 * - A record is signed only from a review comment the person could have
 *   read before they asked, so a queued run can't sign one posted while it
 *   waited.
 *
 * - A comment's run reacts to it once the signer is checked: thumbs up when
 *   every record asked for was done, thumbs down otherwise.
 */
import type { RepoFile } from "./github-contents.ts";
import type { Outcome } from "./outcome.ts";

import { readActionsRepo } from "./actions-env.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import {
  createGitHubClient,
  type Fetch,
  type GitHubClient,
  type PullHead,
} from "./github-client.ts";
import { leaveChecked } from "./leave-draft.ts";
import { describeError, type Output, toTerminalLine } from "./output.ts";
import { currentTimestamp } from "./records.ts";
import { readReviewThread } from "./review-plan.ts";
import { formatOwnText } from "./review-wording.ts";
import { type CheckedHead, checkHead, checkSigner } from "./sign-off-checks.ts";
import {
  listCandidates,
  planSignOff,
  type SignOffPlan,
  wordSignOffComment,
} from "./sign-off-plan.ts";
import {
  readRecordFiles,
  readSignOffConfig,
  type SignedRecords,
  type SignOffConfig,
  signRecords,
} from "./sign-off-records.ts";
import {
  type AskedBy,
  readSignOffAsk,
  type SignOffRequest,
} from "./sign-off-request.ts";

/** How a checked run ended: its exit code, and whether it did it all. */
export type CheckedEnd = {
  /** The run's exit code. @example 0 */
  code: ExitCode;

  /** Whether every record asked for was done. @example true */
  isAllDone: boolean;
};

/** How to ask again, as a clause, by how the person asked. */
const RETRY: Readonly<Record<AskedBy["kind"], string>> = {
  comment: "post the command again",
  manual: "start a new run",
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
  const ask = readSignOffAsk(env);

  if (!ask.isOk) {
    return fail(ask.reason);
  }

  if (ask.value.kind === "ignore") {
    output.info(ask.value.reason);

    return EXIT_CODES.ok;
  }

  const { request } = ask.value;
  const actionsRepo = readActionsRepo(env);

  if (!actionsRepo.isOk) {
    return fail(`${actionsRepo.reason}.`);
  }

  const { askedBy, defaultBranch, login, number } = request;
  const retry = RETRY[askedBy.kind];
  const client = createGitHubClient({
    ...actionsRepo.value,
    commitId: "",
    fetch,
    number,
  });

  // Nothing is posted until the signer is checked, so no one else can make
  // the app comment on an issue or pull request.
  if (env.GITHUB_REF !== `refs/heads/${defaultBranch}`) {
    return fail(
      `This run started from ${env.GITHUB_REF ?? "no ref"}, whose copy of the workflow may not be ${defaultBranch}'s, so start it from ${defaultBranch}.`
    );
  }

  if (env.GITHUB_RUN_ATTEMPT !== "1") {
    return fail(
      `This is a re-run, which keeps the first run's sender whoever re-runs it, so ${retry} instead.`
    );
  }

  // Independent reads, so they run together; each is judged in turn below.
  const [signer, pull, askedAt, nodes] = await Promise.all([
    checkSigner({ client, defaultBranch, login }),
    client.readPullHead(),
    askedBy.kind === "manual"
      ? client.readRunCreatedAt(askedBy.runId)
      : Promise.resolve<Outcome<string>>({
          isOk: true,
          value: askedBy.askedAt,
        }),
    client.readReviewThreads(),
  ]);

  if (!signer.isOk) {
    return fail(signer.reason);
  }

  const fullName = `${actionsRepo.value.owner}/${actionsRepo.value.repo}`;
  const end =
    request.command === "leave-draft"
      ? await leaveChecked({
          client,
          fullName,
          nodes,
          output,
          pull,
          request,
          retry,
        })
      : await signChecked({
          actor: signer.value,
          askedAt,
          client,
          fullName,
          nodes,
          output,
          pull,
          request,
        });

  if (askedBy.kind === "comment") {
    const reacted = await client.createCommentReaction({
      commentId: askedBy.commentId,
      content: end.isAllDone ? "+1" : "-1",
    });

    if (!reacted.isOk) {
      output.error(
        toTerminalLine(`Couldn't react to the comment: ${reacted.reason}`)
      );
    }
  }

  return end.code;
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

/**
 * Sign off what a checked signer asked for, saying on the pull request what
 * was refused.
 *
 * @returns the run's exit code, and whether every record asked was signed.
 */
async function signChecked(params: {
  /** Who signs, as `okf.signers` maps them. @example "human:jjloneman" */
  actor: string;

  /** When they asked, once read. @example `{ isOk: true, value: "…" }` */
  askedAt: Outcome<string>;

  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** The repo the run is in, as `owner/name`. @example "jjloneman/okf-tools" */
  fullName: string;

  /** The review threads, unread. @example `{ isOk: true, value: [] }` */
  nodes: Outcome<unknown[]>;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The pull request's head, once read. @example `{ isOk: true, … }` */
  pull: Outcome<PullHead>;

  /** What the run was asked. @example `{ askedBy: { kind: "manual" }, … }` */
  request: SignOffRequest;
}): Promise<CheckedEnd> {
  const { actor, askedAt, client, fullName, nodes, output, pull, request } =
    params;
  const { askedBy, login, requested } = request;
  const retry = RETRY[askedBy.kind];
  const failed: CheckedEnd = { code: EXIT_CODES.failure, isAllDone: false };
  const refuse = async (reason: string): Promise<CheckedEnd> => {
    await postComment({
      body: wordSignOffComment({ login, outcome: reason }),
      client,
      output,
    });

    output.error(toTerminalLine(reason));

    return failed;
  };

  if (!requested.isOk) {
    return refuse(requested.reason);
  }

  const head = checkHead({ fullName, head: pull });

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
  const candidates = listCandidates({ requested: requested.value, threads });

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
  const { failed: unread, files } = await readRecordFiles({
    client,
    paths: candidates,
    ref: head.value.sha,
  });
  const plan: SignOffPlan = planSignOff({
    askedAt: askedAt.value,
    files: new Map([...files].map(([filePath, file]) => [filePath, file.sha])),
    requested: requested.value,
    retry,
    threads,
    unread: new Map(unread.map(({ path, reason }) => [path, reason])),
  });

  if (plan.sign.length === 0 && plan.refused.length === 0) {
    return refuse(
      "The pull request has no open draft review comment, so there's nothing to sign off."
    );
  }

  const signed = await signPlanned({
    actor,
    client,
    config,
    files,
    head: head.value,
    paths: plan.sign,
    retry,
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

    output.error(toTerminalLine(signed.reason));

    return failed;
  }

  const { commit, records } = signed.value;
  const sign = records.files.map((file) => file.path);
  const refused = [...plan.refused, ...records.refused];

  output.info(
    `${String(sign.length)} signed off as ${actor}${commit === undefined ? "" : ` in ${commit}`}, ${String(refused.length)} refused.`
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

  return {
    code: sign.length > 0 ? EXIT_CODES.ok : EXIT_CODES.failure,
    isAllDone: sign.length > 0 && refused.length === 0,
  };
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

  /** How to ask again, as a clause. @example "start a new run" */
  retry: string;
}): Promise<
  Outcome<{
    /** The new commit, or `undefined` with nothing signed. @example "9f3c" */
    commit: string | undefined;

    /** What was signed and refused. @example `{ files: [], … }` */
    records: SignedRecords;
  }>
> {
  const { actor, client, config, files, head, paths, retry } = params;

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
        reason: `Couldn't commit the sign-off to ${formatOwnText(head.branch)} over ${head.sha}: ${formatOwnText(commit.reason)}. If the branch moved on, ${retry} once the OKF check on its latest commit has run.`,
      };
}
