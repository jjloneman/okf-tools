import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runMv } from "../mv.ts";
import { MV_USAGE, parseMvArgs } from "../options/mv.ts";
import { buildBundleContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf mv`: read its arguments and config, then move the record and
 * rewrite the links to it.
 */
export function runMvCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) =>
      buildBundleContext({ bundles: options.bundles, cwd, output }),
    output,
    parse: parseMvArgs,
    run: runMv,
    usage: MV_USAGE,
  });
}
