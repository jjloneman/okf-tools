import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { parseSignOffArgs, SIGN_OFF_USAGE } from "../options/sign-off.ts";

/**
 * Run `okf sign-off`: read its arguments, then sign off what the run's event
 * asks for, through GitHub's API.
 */
export async function runSignOffCommand(
  params: CommandParams
): Promise<ExitCode> {
  const { args, output } = params;
  const parsed = parseSignOffArgs(args);

  if (parsed.kind === "help") {
    output.info(SIGN_OFF_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${SIGN_OFF_USAGE}`);

    return EXIT_CODES.failure;
  }

  // Loaded only for this command, so no other command loads Octokit; it
  // returns every failure as a reason, so it never throws.
  const { runSignOff } = await import("../sign-off-command.ts");

  return runSignOff({ env: process.env, fetch: globalThis.fetch, output });
}
