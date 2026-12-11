import { DateTime } from "luxon";
import path from "node:path";

import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import {
  parseReviewCommentsArgs,
  REVIEW_COMMENTS_USAGE,
} from "../options/review-comments.ts";
import { answerRefusal } from "./run-command.ts";

/**
 * Run `okf review-comments`: read its argument, then post the drafts with
 * the job's environment and `fetch`.
 */
export async function runReviewCommentsCommand(
  params: CommandParams
): Promise<ExitCode> {
  const { args, cwd, output } = params;
  const parsed = parseReviewCommentsArgs(args);

  if (parsed.kind !== "options") {
    return answerRefusal({
      output,
      refusal: parsed,
      usage: REVIEW_COMMENTS_USAGE,
    });
  }

  // Loaded only for this command, so no other command loads Octokit; it
  // returns every failure as a reason, so it never throws.
  const { runReviewComments } = await import("../review-comments.ts");

  return runReviewComments({
    canReplyInThread: parsed.options.canReplyInThread,
    draftsFile: path.resolve(cwd, parsed.options.draftsFile),
    env: process.env,
    fetch: globalThis.fetch,
    hasCheckbox: parsed.options.hasCheckbox,
    isSignOffComment: parsed.options.isSignOffComment,
    now: DateTime.utc(),
    output,
  });
}
