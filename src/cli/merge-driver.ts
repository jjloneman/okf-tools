import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { runMergeDriver } from "../merge-driver.ts";
import {
  MERGE_DRIVER_USAGE,
  parseMergeDriverArgs,
} from "../options/merge-driver.ts";

/**
 * Run `okf merge-driver`: read the files git passed, then merge them over
 * the current side's.
 *
 * - It needs no repo, config, or bundles: git runs it on the files the
 *   `.gitattributes` line names.
 */
export function runMergeDriverCommand(
  params: Omit<CommandParams, "cwd">
): ExitCode {
  const { args, output } = params;
  const parsed = parseMergeDriverArgs(args);

  if (parsed.kind === "help") {
    output.info(MERGE_DRIVER_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${MERGE_DRIVER_USAGE}`);

    return EXIT_CODES.failure;
  }

  // Git's paths are from where it ran the driver, the repo root, not from
  // the `INIT_CWD` a pnpm script may have left set, which `cwd` can be.
  return runMergeDriver({
    cwd: process.cwd(),
    options: parsed.options,
    output,
  });
}
