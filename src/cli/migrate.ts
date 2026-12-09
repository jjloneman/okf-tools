import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runMigrate } from "../migrate.ts";
import { MIGRATE_USAGE, parseMigrateArgs } from "../options/migrate.ts";
import { buildBundleContext } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf migrate`: read its arguments and config, then plan each bundle's
 * migration, and print, write, or check it.
 */
export function runMigrateCommand(params: CommandParams): Promise<ExitCode> {
  const { args, cwd, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) =>
      buildBundleContext({ bundles: options.bundles, cwd, output }),
    output,
    parse: parseMigrateArgs,
    run: ({ context, options }) => runMigrate({ context, mode: options.mode }),
    usage: MIGRATE_USAGE,
  });
}
