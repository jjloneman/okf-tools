import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { parseTagsArgs, TAGS_USAGE } from "../options/tags.ts";
import { describeError } from "../output.ts";
import { runTags } from "../tags.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf tags`: read its arguments and config, then print every tag with
 * its record count.
 */
export function runTagsCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseTagsArgs(args);

  if (parsed.kind === "help") {
    output.info(TAGS_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${TAGS_USAGE}`);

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

    return runTags({ context: context.value, format: options.format });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
