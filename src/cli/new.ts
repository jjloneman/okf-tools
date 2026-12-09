import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runNew } from "../new-record.ts";
import { NEW_USAGE, parseNewArgs } from "../options/new.ts";
import { buildBundleContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf new`: read its arguments and config, then write the record and its
 * index line.
 */
export function runNewCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) =>
      buildBundleContext({ bundles: options.bundles, cwd, output }),
    output,
    parse: parseNewArgs,
    run: runNew,
    usage: NEW_USAGE,
  });
}
