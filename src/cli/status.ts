import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { parseStatusArgs, STATUS_USAGE } from "../options/status.ts";
import { describeError } from "../output.ts";
import { runStatus } from "../status.ts";
import { buildContext } from "./context.ts";

/**
 * Run `okf status`: read its arguments and config, then print the report.
 *
 * - Exits `0` whatever the records hold; only a usage error, a config it
 *   can't use, a named path that isn't a record in the bundles, or a bundle
 *   it can't list exits `1`.
 */
export function runStatusCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseStatusArgs(args);

  if (parsed.kind === "help") {
    output.info(STATUS_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${STATUS_USAGE}`);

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

    return runStatus({ context: context.value, options });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
