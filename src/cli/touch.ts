import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { parseTouchArgs, TOUCH_USAGE } from "../options/touch.ts";
import { describeError } from "../output.ts";
import { runTouch } from "../touch.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf touch`: read its arguments and config, then re-stamp each record's
 * `generated`.
 */
export function runTouchCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseTouchArgs(args);

  if (parsed.kind === "help") {
    output.info(TOUCH_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${TOUCH_USAGE}`);

    return EXIT_CODES.failure;
  }

  const { options } = parsed;

  try {
    const context = buildBundleContext({
      bundles: options.bundles,
      cwd,
      output,
    });

    if (!context.isOk) {
      output.error(context.reason);

      return EXIT_CODES.failure;
    }

    return runTouch({ context: context.value, options });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
