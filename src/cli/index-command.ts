import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runIndex } from "../index-command.ts";
import { INDEX_USAGE, parseIndexArgs } from "../options/index-command.ts";
import { buildBundleContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf index`: read its arguments and config, then sync each index, or
 * with `--check` report the ones out of date.
 */
export function runIndexCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) =>
      buildBundleContext({ bundles: options.bundles, cwd, output }),
    output,
    parse: parseIndexArgs,
    run: ({ context, options }) =>
      runIndex({ context, isCheck: options.isCheck }),
    usage: INDEX_USAGE,
  });
}
