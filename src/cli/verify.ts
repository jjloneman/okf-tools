import type { ExitCode } from "../exit-codes.ts";
import type { Program } from "../output.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { runInteractive } from "../interactive.ts";
import { runNonInteractive } from "../non-interactive.ts";
import { formatVerifyUsage, parseCliArgs } from "../options/verify.ts";
import { describeError } from "../output.ts";
import { runRevoke } from "../revoke.ts";
import { buildContext } from "./context.ts";

/**
 * Run the verify command: read its arguments and config, then verify records
 * with prompts, or with none under `--yes`, or revoke the signer's own
 * sign-offs under `--revoke`.
 */
export async function runVerify(
  params: {
    /** Whether a terminal is attached to prompt in. @example true */
    isInteractive: boolean;

    /** The program's name, which says how it was run. @example "okf" */
    program: Program;
  } & CommandParams
): Promise<ExitCode> {
  const { args, cwd, isInteractive, output, program } = params;
  const command = program === "okf" ? "okf verify" : "okf-verify";
  const parsed = parseCliArgs(args);

  if (parsed.kind === "help") {
    output.info(formatVerifyUsage(command));

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${formatVerifyUsage(command)}`);

    return EXIT_CODES.failure;
  }

  const { options } = parsed;

  try {
    const context = buildContext({ cwd, options, output });

    if (!context.isOk) {
      output.error(context.reason);

      return EXIT_CODES.failure;
    }

    if (options.isRevoke) {
      return runRevoke({
        context: context.value,
        isDryRun: options.isDryRun,
        recordPaths: options.recordPaths,
      });
    }

    if (options.isYes) {
      return runNonInteractive({ context: context.value, options });
    }

    if (!isInteractive) {
      output.error(
        "Prompts need an interactive terminal. To run without one, pass --yes with --changed or record paths."
      );

      return EXIT_CODES.failure;
    }

    return await runInteractive(context.value);
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
