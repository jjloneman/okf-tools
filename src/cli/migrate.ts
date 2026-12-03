import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { runMigrate } from "../migrate.ts";
import { MIGRATE_USAGE, parseMigrateArgs } from "../options/migrate.ts";
import { describeError } from "../output.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf migrate`: read its arguments and config, then plan each bundle's
 * migration, and print, write, or check it.
 */
export function runMigrateCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseMigrateArgs(args);

  if (parsed.kind === "help") {
    output.info(MIGRATE_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${MIGRATE_USAGE}`);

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

    return runMigrate({ context: context.value, mode: options.mode });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
