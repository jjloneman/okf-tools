import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { parseTouchArgs, TOUCH_USAGE } from "../options/touch.ts";
import { runTouch } from "../touch.ts";
import { buildBundleContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf touch`: read its arguments and config, then re-stamp each record's
 * `generated`.
 */
export function runTouchCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) =>
      buildBundleContext({ bundles: options.bundles, cwd, output }),
    output,
    parse: parseTouchArgs,
    run: runTouch,
    usage: TOUCH_USAGE,
  });
}
