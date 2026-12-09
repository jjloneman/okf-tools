import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { parseTagsArgs, TAGS_USAGE } from "../options/tags.ts";
import { runTags } from "../tags.ts";
import { buildBundleContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf tags`: read its arguments and config, then print every tag with
 * its record count.
 */
export function runTagsCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) =>
      buildBundleContext({ bundles: options.bundles, cwd, output }),
    output,
    parse: parseTagsArgs,
    run: ({ context, options }) => runTags({ context, format: options.format }),
    usage: TAGS_USAGE,
  });
}
