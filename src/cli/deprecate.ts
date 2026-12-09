import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runDeprecate } from "../deprecate.ts";
import { DEPRECATE_USAGE, parseDeprecateArgs } from "../options/deprecate.ts";
import { buildBundleContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf deprecate`: read its arguments and config, then deprecate each
 * record.
 */
export function runDeprecateCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) =>
      buildBundleContext({ bundles: options.bundles, cwd, output }),
    output,
    parse: parseDeprecateArgs,
    run: runDeprecate,
    usage: DEPRECATE_USAGE,
  });
}
