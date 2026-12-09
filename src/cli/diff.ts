import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runDiff } from "../diff.ts";
import { DIFF_USAGE, parseDiffArgs } from "../options/diff.ts";
import { buildContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run the diff command: read its arguments and config, then print each
 * record's changes since its last sign-off.
 */
export function runDiffCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) => buildContext({ cwd, options, output }),
    output,
    parse: parseDiffArgs,
    run: ({ context, options }) =>
      runDiff({ context, recordPaths: options.recordPaths }),
    usage: DIFF_USAGE,
  });
}
