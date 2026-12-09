import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { parseSignOffArgs, SIGN_OFF_USAGE } from "../options/sign-off.ts";
import { answerRefusal } from "./run-command.ts";

/**
 * Run `okf sign-off`: read its arguments, then sign off what the run's event
 * asks for, through GitHub's API.
 */
export async function runSignOffCommand(
  params: CommandParams
): Promise<ExitCode> {
  const { args, output } = params;
  const parsed = parseSignOffArgs(args);

  if (parsed.kind !== "options") {
    return answerRefusal({ output, refusal: parsed, usage: SIGN_OFF_USAGE });
  }

  // Loaded only for this command, so no other command loads Octokit; it
  // returns every failure as a reason, so it never throws.
  const { runSignOff } = await import("../sign-off-command.ts");

  return runSignOff({ env: process.env, fetch: globalThis.fetch, output });
}
