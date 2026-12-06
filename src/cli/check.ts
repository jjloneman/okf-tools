import path from "node:path";

import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runCheck } from "../check.ts";
import { EXIT_CODES } from "../exit-codes.ts";
import {
  CHECK_USAGE,
  FORMAT_USAGE,
  parseCheckArgs,
  parseFormatArgs,
} from "../options/check.ts";
import { describeError } from "../output.ts";
import { buildBundleContext } from "./context.ts";

/**
 * Run `okf check`, or `okf format` as `okf check --fix`: read its arguments
 * and config, then report what the rules find in the bundles, fixing first
 * what has one obvious fix when asked.
 */
export function runCheckCommand(
  params: {
    /** Whether it was run as `okf format`, not `okf check`. @example false */
    isFormat: boolean;
  } & CommandParams
): ExitCode {
  const { args, cwd, isFormat, output } = params;
  const parsed = isFormat ? parseFormatArgs(args) : parseCheckArgs(args);
  const usage = isFormat ? FORMAT_USAGE : CHECK_USAGE;

  if (parsed.kind === "help") {
    output.info(usage);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${usage}`);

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

    return runCheck({
      context: context.value,
      drafts: context.value.drafts,
      format: options.format,
      houseRules: context.value.rules,
      isChanged: options.isChanged,
      isDryRun: options.isDryRun,
      isFix: isFormat || options.isFix,
      isGitHubActions: process.env.GITHUB_ACTIONS === "true",
      isStrict: options.isStrict,
      reviewFile:
        options.reviewFile === undefined
          ? undefined
          : path.resolve(cwd, options.reviewFile),
    });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
