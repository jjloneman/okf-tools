import path from "node:path";

import type { ExitCode } from "../exit-codes.ts";

import { runCheck } from "../check.ts";
import {
  CHECK_USAGE,
  FORMAT_USAGE,
  parseCheckArgs,
  parseFormatArgs,
} from "../options/check.ts";
import { readReviewHead } from "../review-head.ts";
import { listConfigFindings } from "../unknown-settings.ts";
import {
  buildBundleContext,
  type CommandParams,
  readRuleSigners,
} from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/**
 * Run `okf check`, or `okf format` as `okf check --fix`: read its arguments
 * and config, then report what the rules find in the bundles, and each key of
 * the config that isn't a setting, fixing first what has one obvious fix when
 * asked.
 */
export function runCheckCommand(
  params: {
    /** Whether it was run as `okf format`, not `okf check`. @example false */
    isFormat: boolean;
  } & CommandParams
): Promise<ExitCode> {
  const { args, cwd, isFormat, output } = params;

  return runParsedCommand({
    args,
    buildContext: (options) => {
      const bundles = buildBundleContext({
        bundles: options.bundles,
        cwd,
        output,
      });

      if (!bundles.isOk) {
        return bundles;
      }

      const signers = readRuleSigners(bundles.value);

      return signers.isOk
        ? { isOk: true, value: { ...bundles.value, signers: signers.value } }
        : signers;
    },
    output,
    parse: isFormat ? parseFormatArgs : parseCheckArgs,
    run: ({ context, options }) =>
      runCheck({
        configFindings: listConfigFindings(context.files),
        context,
        drafts: context.drafts,
        format: options.format,
        houseRules: context.rules,
        isChanged: options.isChanged,
        isDryRun: options.isDryRun,
        isFix: isFormat || options.isFix,
        isGitHubActions: process.env.GITHUB_ACTIONS === "true",
        isStrict: options.isStrict,
        reviewFile:
          options.reviewFile === undefined
            ? undefined
            : path.resolve(cwd, options.reviewFile),
        reviewHead:
          options.reviewFile === undefined
            ? undefined
            : readReviewHead(process.env),
        signers: context.signers,
      }),
    usage: isFormat ? FORMAT_USAGE : CHECK_USAGE,
  });
}
