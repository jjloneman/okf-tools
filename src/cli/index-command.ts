import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { runIndex } from "../index-command.ts";
import { INDEX_USAGE, parseIndexArgs } from "../options/index-command.ts";
import { describeError } from "../output.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf index`: read its arguments and config, then sync each index, or
 * with `--check` report the ones out of date.
 */
export function runIndexCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseIndexArgs(args);

  if (parsed.kind === "help") {
    output.info(INDEX_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${INDEX_USAGE}`);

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

    return runIndex({ context: context.value, isCheck: options.isCheck });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
