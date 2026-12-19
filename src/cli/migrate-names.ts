import type { ExitCode } from "../exit-codes.ts";

import { runMigrateNames } from "../migrate-names.ts";
import {
  MIGRATE_NAMES_USAGE,
  parseMigrateNamesArgs,
} from "../options/migrate-names.ts";
import { buildBundleContext, type CommandParams } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf migrate-names`: read its arguments and config, then plan the move
 * across every bundle, and print or write it.
 */
export function runMigrateNamesCommand(
  params: CommandParams
): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: () => buildBundleContext({ bundles: undefined, cwd, output }),
    output,
    parse: parseMigrateNamesArgs,
    run: ({ context, options }) =>
      runMigrateNames({ context, shouldWrite: options.shouldWrite }),
    usage: MIGRATE_NAMES_USAGE,
  });
}
