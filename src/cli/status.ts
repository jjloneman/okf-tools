import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { parseStatusArgs, STATUS_USAGE } from "../options/status.ts";
import { runStatus } from "../status.ts";
import { buildContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf status`: read its arguments and config, then print the report.
 *
 * - Exits `0` whatever the records hold; only a usage error, a config it
 *   can't use, a named path that isn't a record in the bundles, or a bundle
 *   it can't list exits `1`.
 */
export function runStatusCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) => buildContext({ cwd, options, output }),
    output,
    parse: parseStatusArgs,
    run: runStatus,
    usage: STATUS_USAGE,
  });
}
