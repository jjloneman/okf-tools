import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runDiff } from "../diff.ts";
import { EXIT_CODES } from "../exit-codes.ts";
import { DIFF_USAGE, parseDiffArgs } from "../options/diff.ts";
import { describeError } from "../output.ts";
import { buildContext } from "./context.ts";

/**
 * Run the diff command: read its arguments and config, then print each
 * record's changes since its last sign-off.
 */
export function runDiffCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseDiffArgs(args);

  if (parsed.kind === "help") {
    output.info(DIFF_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${DIFF_USAGE}`);

    return EXIT_CODES.failure;
  }

  const { options } = parsed;

  try {
    const context = buildContext({
      cwd,
      options: { ...options, shouldCommit: false, staleIn: undefined },
      output,
    });

    if (!context.isOk) {
      output.error(context.reason);

      return EXIT_CODES.failure;
    }

    return runDiff({
      context: context.value,
      recordPaths: options.recordPaths,
    });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
