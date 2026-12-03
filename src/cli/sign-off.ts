import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { parseSignOffArgs, SIGN_OFF_USAGE } from "../options/sign-off.ts";
import { runVerify } from "./verify.ts";

/**
 * Run `okf sign-off`: read its arguments, then sign off what the run's event
 * asks for, through `okf verify --yes`.
 */
export async function runSignOffCommand(
  params: CommandParams
): Promise<ExitCode> {
  const { args, cwd, output } = params;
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

  return runSignOff({
    cwd,
    env: process.env,
    fetch: globalThis.fetch,
    output,
    verify: ({ actor, paths }) =>
      runVerify({
        args: ["--yes", "--by", actor, "--", ...paths],
        cwd,
        isInteractive: false,
        output,
        program: "okf",
      }),
  });
}
