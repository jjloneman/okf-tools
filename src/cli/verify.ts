import type { Program } from "../output.ts";

import { EXIT_CODES, type ExitCode } from "../exit-codes.ts";
import { runInteractive } from "../interactive.ts";
import { checkSignerActor } from "../named-actor.ts";
import { runNonInteractive } from "../non-interactive.ts";
import { formatVerifyUsage, parseCliArgs } from "../options/verify.ts";
import { runRevoke } from "../revoke.ts";
import { buildContext, type CommandParams } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run the verify command: read its arguments and config, then verify records
 * with prompts, or with none under `--yes`, or revoke the signer's own
 * sign-offs under `--revoke`.
 */
export function runVerify(
  params: {
    /** Whether a terminal is attached to prompt in. @example true */
    isInteractive: boolean;

    /** The program's name, which says how it was run. @example "okf" */
    program: Program;
  } & CommandParams
): Promise<ExitCode> {
  const { args, cwd, isInteractive, output, program } = params;

  return runParsedCommand({
    args,
    buildContext: (options) => {
      /*
       * A sign-off writes `--by` into each record, so the old form is refused
       * there.
       *
       * - `--revoke` writes no actor and matches the signer as written, so it
       *   still takes the old form, to revoke a sign-off okf migrate-names
       *   left as it was.
       */
      const refused =
        options.by === undefined || options.isRevoke
          ? undefined
          : checkSignerActor(options.by);

      return refused === undefined
        ? buildContext({ cwd, options, output })
        : { isOk: false, reason: refused };
    },
    output,
    parse: parseCliArgs,
    run: ({ context, options }) => {
      if (options.isRevoke) {
        return runRevoke({
          context,
          isDryRun: options.isDryRun,
          recordPaths: options.recordPaths,
        });
      }

      if (options.isYes) {
        return runNonInteractive({ context, options });
      }

      if (!isInteractive) {
        output.error(
          "Prompts need an interactive terminal. To run without one, pass --yes with --changed or record paths."
        );

        return EXIT_CODES.failure;
      }

      return runInteractive(context);
    },
    usage: formatVerifyUsage(program === "okf" ? "okf verify" : "okf-verify"),
  });
}
