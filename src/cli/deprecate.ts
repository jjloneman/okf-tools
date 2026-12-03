import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runDeprecate } from "../deprecate.ts";
import { EXIT_CODES } from "../exit-codes.ts";
import { DEPRECATE_USAGE, parseDeprecateArgs } from "../options/deprecate.ts";
import { describeError } from "../output.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf deprecate`: read its arguments and config, then deprecate each
 * record.
 */
export function runDeprecateCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseDeprecateArgs(args);

  if (parsed.kind === "help") {
    output.info(DEPRECATE_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${DEPRECATE_USAGE}`);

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

    return runDeprecate({ context: context.value, options });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
