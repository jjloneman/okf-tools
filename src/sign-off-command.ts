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
 * - A person asks with a `workflow_dispatch` run, a `/okf verify` comment
 *   on the pull request's conversation, or a tick of the sign-off comment's
 *   checkbox, read by `sign-off-request.ts`; any other event, comment or
 *   edit does nothing, and exits `0`. A re-run is refused, since it keeps
 *   the first run's sender whoever re-runs it.
 *
 * - A tick asks for what `/okf verify all` does; `sign-off-tick.ts` finds it
 *   in the comment's edit history before the signer is judged, so an edit
 *   that isn't the sender's tick ends quietly.
 *
 * - A `/okf leave-draft` comment goes through the same checks, then to
 *   `leave-draft.ts`, which marks the records left in the sign-off comment
 *   instead.
 *
 * - A relay run's `workflow_run` asks for the person's replies in review
 *   threads: `sign-off-reply.ts` picks them from the threads before the
 *   signer is judged, so a review comment that holds no command does
 *   nothing and exits `0`, then `answer-replies.ts` answers each one.
 *
 * - A record is signed only from a line of the sign-off comment the person
 *   could have read before they asked, so a queued run can't sign one
 *   posted while it waited; `sign-off-anchors.ts` reads the lines.
 *
 * - A comment's run reacts to it once the signer is checked: thumbs up when
 *   every record asked for was done, thumbs down otherwise. A tick's run
 *   reacts to nothing, since a reaction on the bot's sign-off comment would
 *   read as the bot's own; its commit, or its refusal, answers it.
 */
import type { Outcome } from "./outcome.ts";
import type { DraftAnchor } from "./sign-off-history.ts";

import { readActionsRepo } from "./actions-env.ts";
import { answerReplies, REPLY_RETRY } from "./answer-replies.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import {
  createGitHubClient,
  type Fetch,
  type GitHubClient,
  type PullHead,
} from "./github-client.ts";
import { leaveChecked, NO_ACTIONS_TOKEN } from "./leave-draft.ts";
import { type Output, toTerminalLine } from "./output.ts";
import { readReviewThread } from "./review-plan.ts";
import { loadAnchors } from "./sign-off-anchors.ts";
import { checkHead, checkSigner } from "./sign-off-checks.ts";
import {
  listCandidates,
  planSignOff,
  type SignOffPlan,
  wordSignOffComment,
} from "./sign-off-plan.ts";
import {
  readRecordFiles,
  readSignOffConfig,
  type SignOffConfig,
  signPlanned,
} from "./sign-off-records.ts";
import { pickReplies } from "./sign-off-reply.ts";
import {
  type AskedBy,
  type CheckboxRequest,
  type CommentRequest,
  type ManualRequest,
  readSignOffAsk,
  type SignOffRequest,
} from "./sign-off-request.ts";
import { loadTick, MISSING_TICK, type TickRead } from "./sign-off-tick.ts";

/** Why nothing was signed when every ready record was left, by how asked. */
const ALL_LEFT = {
  all: "Every record the sign-off comment lists as ready was left as a draft, so `all` has nothing to sign off; to sign one off anyway, name a record /okf leave-draft left, as in `/okf verify <path>`, or unresolve a record's review comment first.",
  checkbox:
    "Every record the sign-off comment lists as ready was left as a draft, so the checkbox has nothing to sign off; to sign one off anyway, post `/okf verify <path>` naming a record /okf leave-draft left.",
} as const;

/** How a checked run ended: its exit code, and whether it did it all. */
export type CheckedEnd = {
  /** The run's exit code. @example 0 */
  code: ExitCode;

  /** Whether every record asked for was done. @example true */
  isAllDone: boolean;
};

/** The sign-off comment's lines for a run that never reads them. */
const NO_ANCHORS: Outcome<Map<string, DraftAnchor>> = {
  isOk: true,
  value: new Map(),
};

/** How to ask again, as a clause, by how the person asked. */
const RETRY: Readonly<Record<AskedBy["kind"], string>> = {
  checkbox: "untick the checkbox and tick it again, or post `/okf verify all`",
  comment: "post the command again",
  manual: "start a new run",
  reply: REPLY_RETRY,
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
  const [signer, pull, asked, nodes] = await Promise.all([
    checkSigner({ client, defaultBranch, login }),
    client.readPullHead(),
    readAsked({ client, request }),

    // A leave-draft comment goes by the sign-off comment's lines alone.
    request.command === "leave-draft"
      ? Promise.resolve<Outcome<unknown[]>>({ isOk: true, value: [] })
      : client.readReviewThreads(),
  ]);
  const fullName = `${actionsRepo.value.owner}/${actionsRepo.value.repo}`;

  // Before the signer is judged, so an edit that isn't a tick, anyone's,
  // ends quietly.
  if (asked.kind === "ignore") {
    output.info(asked.reason);

    return EXIT_CODES.ok;
  }

  if (request.command === "reply") {
    if (!nodes.isOk) {
      return fail(`Couldn't read the review threads: ${nodes.reason}`);
    }

    // Before the signer is judged, so a review comment that asks nothing,
    // anyone's, ends quietly.
    const asks = pickReplies({
      actorId: request.askedBy.actorId,
      nodes: nodes.value,
      runCreatedAt: request.askedBy.runCreatedAt,
    });

    if (asks.length === 0) {
      output.info(
        `Nothing to do: ${login} has no new /okf verify or /okf leave-draft reply in a review thread okf started.`
      );

      return EXIT_CODES.ok;
    }

    if (!signer.isOk) {
      return fail(signer.reason);
    }

    // Read only once a reply asks for a sign-off, which alone reads them.
    return answerReplies({
      actor: signer.value,
      anchors: asks.some(({ command }) => command === "verify")
        ? await loadAnchors(client)
        : NO_ANCHORS,
      asks,
      client,
      fullName,
      login,
      output,
      pull,
      threads: nodes.value.flatMap((node) => readReviewThread(node) ?? []),
    });
  }

  if (!signer.isOk) {
    return fail(signer.reason);
  }

  if (asked.kind === "missing") {
    await postComment({
      body: wordSignOffComment({ login, outcome: MISSING_TICK }),
      client,
      output,
    });

    return fail(MISSING_TICK);
  }

  const end =
    request.command === "leave-draft"
      ? await leaveChecked({
          // Made only here, once the signer passed, so the workflow's own
          // token is never used for anyone else.
          actions:
            env.OKF_ACTIONS_TOKEN === undefined || env.OKF_ACTIONS_TOKEN === ""
              ? { isOk: false, reason: NO_ACTIONS_TOKEN }
              : {
                  isOk: true,
                  value: createGitHubClient({
                    ...actionsRepo.value,
                    commitId: "",
                    fetch,
                    number,
                    token: env.OKF_ACTIONS_TOKEN,
                  }),
                },
          client,
          fullName,
          output,
          pull,
          request,
          retry,
        })
      : await signChecked({
          actor: signer.value,
          anchors: asked.anchors,
          askedAt: asked.askedAt,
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
      where: "conversation",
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
 * Read when the person asked and the sign-off comment's lines, as the run
 * needs them: a tick's from the comment's edit history, a manual run's
 * time from its creation, and a comment's or a reply's from its event.
 */
async function readAsked(params: {
  /** The pull request's client. @example `createGitHubClient(target)` */
  client: GitHubClient;

  /** What the run was asked. @example `{ askedBy: { kind: "manual" }, … }` */
  request: SignOffRequest;
}): Promise<TickRead> {
  const { client, request } = params;
  const { askedBy, login } = request;

  if (askedBy.kind === "checkbox") {
    return loadTick({ ask: askedBy, client, login });
  }

  const [askedAt, anchors] = await Promise.all([
    askedBy.kind === "manual"
      ? client.readRunCreatedAt(askedBy.runId)
      : Promise.resolve<Outcome<string>>({
          isOk: true,
          value:
            askedBy.kind === "comment" ? askedBy.askedAt : askedBy.runCreatedAt,
        }),
    request.command === "verify"
      ? loadAnchors(client)
      : Promise.resolve(NO_ANCHORS),
  ]);

  return { anchors, askedAt, kind: "read" };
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

  /**
   * The sign-off comment's lines, once read.
   *
   * @example `{ isOk: true, value: new Map() }`
   */
  anchors: Outcome<Map<string, DraftAnchor>>;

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
  request: CheckboxRequest | CommentRequest | ManualRequest;
}): Promise<CheckedEnd> {
  const {
    actor,
    anchors,
    askedAt,
    client,
    fullName,
    nodes,
    output,
    pull,
    request,
  } = params;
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
    return refuse(
      askedBy.kind === "checkbox"
        ? askedAt.reason
        : `Couldn't read when this run started: ${askedAt.reason}`
    );
  }

  if (!nodes.isOk) {
    return refuse(`Couldn't read the review threads: ${nodes.reason}`);
  }

  if (!anchors.isOk) {
    return refuse(anchors.reason);
  }

  const threads = nodes.value.flatMap((node) => readReviewThread(node) ?? []);
  const candidates = listCandidates({
    anchors: anchors.value,
    requested: requested.value,
  });

  /*
   * Only what a sign-off could need is read, at the same head.
   *
   * - Only the records the plan could sign, so a pull request with many
   *   drafts costs no more reads than the records asked for.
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
    anchors: anchors.value,
    askedAt: askedAt.value,
    files: new Map([...files].map(([filePath, file]) => [filePath, file.sha])),
    requested: requested.value,
    retry,
    threads,
    unread: new Map(unread.map(({ path, reason }) => [path, reason])),
  });

  if (plan.sign.length === 0 && plan.refused.length === 0) {
    return refuse(
      anchors.value.size === 0
        ? "The sign-off comment lists no record as ready to sign off, so there's nothing to sign off."
        : ALL_LEFT[askedBy.kind === "checkbox" ? "checkbox" : "all"]
    );
  }

  const signed = await signPlanned({
    actor,
    client,
    config,
    files,
    head: head.value,
    retry,
    targets: plan.sign,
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
