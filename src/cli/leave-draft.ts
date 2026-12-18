import {
  cancel,
  confirm,
  intro,
  isCancel,
  multiselect,
  outro,
} from "@clack/prompts";

import type { Output } from "../output.ts";
import type { RequestedPaths } from "../sign-off-plan.ts";

import { EXIT_CODES, type ExitCode } from "../exit-codes.ts";
import { createGhRunner, type GhRun } from "../gh.ts";
import { findRepoRoot } from "../git.ts";
import {
  checkRequested,
  type DraftChoices,
  hasListedDraft,
  listDraftChoices,
  postComment,
  wordLeaveDraft,
} from "../leave-draft-post.ts";
import {
  findPullTarget,
  readPullHead,
  readSignedInLogin,
  readSignOffLines,
} from "../leave-draft-pull.ts";
import {
  LEAVE_DRAFT_USAGE,
  parseLeaveDraftArgs,
} from "../options/leave-draft.ts";
import { answerRefusal } from "./run-command.ts";

/** What prints once the comment is posted, about the run that answers it. */
const ANSWERED_BY =
  "okf-sign-off.yml answers it when its call sets `commands: true`, and ⏳ OKF drafts updates once that run finishes.";

/**
 * Run `okf leave-draft`: find the pull request, read its sign-off comment,
 * pick the drafts in the prompts or take them from `--yes`, then post the
 * `/okf leave-draft` comment as the person, with `gh`.
 *
 * @returns `0` once posted, or for a dry run or a cancel; `2` when no draft
 *   can be left; `1` for anything that stops it.
 */
export async function runLeaveDraftCommand(params: {
  /** The arguments after `leave-draft`. @example ["--yes", "all"] */
  args: readonly string[];

  /** Where the command was run. @example "/repo" */
  cwd: string;

  /**
   * Runs `gh`, `gh` itself in the repo's root when left out.
   *
   * @example `createGhRunner("/repo")`
   */
  gh?: GhRun | undefined;

  /** Whether a terminal is attached to prompt in. @example true */
  isInteractive: boolean;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<ExitCode> {
  const { args, cwd, isInteractive, output } = params;
  const parsed = parseLeaveDraftArgs(args);

  if (parsed.kind !== "options") {
    return answerRefusal({ output, refusal: parsed, usage: LEAVE_DRAFT_USAGE });
  }

  const { isDryRun, isYes, pr, requested } = parsed.options;

  if (!isYes && !isInteractive) {
    output.error(
      "Prompts need an interactive terminal. To run without one, pass --yes with all or record paths."
    );

    return EXIT_CODES.failure;
  }

  const root = findRepoRoot(cwd);

  if (!root.isOk) {
    output.error(root.reason);

    return EXIT_CODES.failure;
  }

  const gh = params.gh ?? createGhRunner(root.value);
  const target = await findPullTarget({ gh, pr, repoRoot: root.value });

  if (!target.isOk) {
    output.error(target.reason);

    return EXIT_CODES.failure;
  }

  const login = await readSignedInLogin({ gh, host: target.value.host });

  if (!login.isOk) {
    output.error(login.reason);

    return EXIT_CODES.failure;
  }

  const lines = await readSignOffLines({ gh, target: target.value });

  if (!lines.isOk) {
    output.error(lines.reason);

    return EXIT_CODES.failure;
  }

  const choices = listDraftChoices(lines.value);

  if (choices.unlisted > 0) {
    output.info(
      choices.unlisted === 1
        ? "1 more draft waits that the sign-off comment had no room to list; this can't leave it, so verify it in a terminal."
        : `${choices.unlisted} more drafts wait that the sign-off comment had no room to list; this can't leave them, so verify them in a terminal.`
    );
  }

  if (requested === "all" && !hasListedDraft(choices)) {
    output.info("The sign-off comment lists no draft that can be left.");

    return EXIT_CODES.nothingToVerify;
  }

  const chosen =
    requested ?? (await chooseDrafts({ choices, login: login.value, output }));

  if (typeof chosen === "number") {
    return chosen;
  }

  const checked = checkRequested({ choices, requested: chosen });
  const body = checked.isOk ? wordLeaveDraft(checked.value) : checked;

  if (!body.isOk) {
    output.error(body.reason);

    return EXIT_CODES.failure;
  }

  const head = await readPullHead({ gh, target: target.value });

  if (!head.isOk || head.value !== target.value.head) {
    output.error(
      head.isOk
        ? `${target.value.url} moved to ${head.value.slice(0, 7)} while you chose; try again once the OKF check on it has run.`
        : head.reason
    );

    return EXIT_CODES.failure;
  }

  if (isDryRun) {
    output.info(
      `Would post this on ${target.value.url} as ${login.value}, and posted nothing:`
    );

    output.data(body.value);

    return EXIT_CODES.ok;
  }

  const posted = await postComment({
    body: body.value,
    gh,
    target: target.value,
  });

  if (!posted.isOk) {
    output.error(posted.reason);

    return EXIT_CODES.failure;
  }

  output.info(`Posted ${posted.value} as ${login.value}.`);
  output.info(ANSWERED_BY);

  return EXIT_CODES.ok;
}

/**
 * Ask which drafts to leave, then to confirm posting as the signed-in login.
 *
 * - A draft already left or blocked is listed but can't be picked.
 *
 * @returns the drafts chosen, or the exit code when none is: `2` with none
 *   to pick, `0` on a cancel.
 */
async function chooseDrafts(params: {
  /** The sign-off comment's drafts. @example `{ open: ["docs/a.md"], … }` */
  choices: DraftChoices;

  /** Who `gh` posts as. @example "jjloneman" */
  login: string;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<ExitCode | RequestedPaths> {
  const { choices, login, output } = params;

  if (choices.open.length === 0) {
    output.info(
      choices.alreadyLeft.length === 0
        ? "The sign-off comment lists no draft that can be left."
        : "Every draft the sign-off comment lists is already left; pass --yes all to post again, which posts ⏳ OKF drafts again."
    );

    return EXIT_CODES.nothingToVerify;
  }

  intro("Leave drafts as drafts");

  const picked = await multiselect({
    message: "Which drafts do you leave as drafts?",
    options: [
      ...choices.open.map((path) => ({ label: path, value: path })),
      ...choices.alreadyLeft.map((path) => ({
        disabled: true,
        hint: "already left",
        label: path,
        value: path,
      })),
      ...choices.blocked.map((path) => ({
        disabled: true,
        hint: "okf.drafts: block; verify it instead",
        label: path,
        value: path,
      })),
    ],
    required: true,
  });

  if (isCancel(picked)) {
    cancel("Nothing posted.");

    return EXIT_CODES.ok;
  }

  const isConfirmed = await confirm({
    message: `Post /okf leave-draft for ${picked.length === 1 ? "this draft" : `these ${picked.length} drafts`} as ${login}?`,
  });

  if (isCancel(isConfirmed) || !isConfirmed) {
    cancel("Nothing posted.");

    return EXIT_CODES.ok;
  }

  outro("Posting");

  return picked;
}
