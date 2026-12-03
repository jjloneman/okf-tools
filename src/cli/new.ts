import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { runNew } from "../new-record.ts";
import { NEW_USAGE, parseNewArgs } from "../options/new.ts";
import { describeError } from "../output.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf new`: read its arguments and config, then write the record and its
 * index line.
 */
export function runNewCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseNewArgs(args);

  if (parsed.kind === "help") {
    output.info(NEW_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${NEW_USAGE}`);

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

    return runNew({ context: context.value, options });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
