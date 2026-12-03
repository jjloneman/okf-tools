import path from "node:path";

import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import {
  parseReviewCommentsArgs,
  REVIEW_COMMENTS_USAGE,
} from "../options/review-comments.ts";

/**
 * Run `okf review-comments`: read its argument, then post the drafts with
 * the job's environment and `fetch`.
 */
export async function runReviewCommentsCommand(
  params: CommandParams
): Promise<ExitCode> {
  const { args, cwd, output } = params;
  const parsed = parseReviewCommentsArgs(args);

  if (parsed.kind === "help") {
    output.info(REVIEW_COMMENTS_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${REVIEW_COMMENTS_USAGE}`);

    return EXIT_CODES.failure;
  }

  // Loaded only for this command, so no other command loads Octokit; it
  // returns every failure as a reason, so it never throws.
  const { runReviewComments } = await import("../review-comments.ts");

  return runReviewComments({
    draftsFile: path.resolve(cwd, parsed.options.draftsFile),
    env: process.env,
    fetch: globalThis.fetch,
    output,
  });
}
