import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { runMv } from "../mv.ts";
import { MV_USAGE, parseMvArgs } from "../options/mv.ts";
import { describeError } from "../output.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf mv`: read its arguments and config, then move the record and
 * rewrite the links to it.
 */
export function runMvCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseMvArgs(args);

  if (parsed.kind === "help") {
    output.info(MV_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${MV_USAGE}`);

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

    return runMv({ context: context.value, options });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
