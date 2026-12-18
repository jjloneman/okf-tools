import type { DisplayNames } from "../display-names.ts";
import type { ExitCode } from "../exit-codes.ts";
import type { Outcome } from "../outcome.ts";
import type { BundleContext } from "../run-context.ts";

import { describeSettings } from "../okf-block.ts";
import { DASHBOARD_USAGE, parseDashboardArgs } from "../options/dashboard.ts";
import { listSigningActors } from "../signing-actors.ts";
import { buildBundleContext, type CommandParams } from "./context.ts";
import { runParsedCommand } from "./run-command.ts";

/** What a run reads: the bundles, and whose sign-off counts. */
type DashboardContext = {
  /** The repo and its bundles. @example `{ bundleDirs: ["kb"], … }` */
  bundles: BundleContext;

  /**
   * The names `okf.displayNames` gives the signers, which their sign-offs
   * write.
   *
   * @example `{ "human:TrazomGnagflow1756": "Wolfgang Amadeus Mozart" }`
   */
  displayNames: DisplayNames;

  /** Every actor whose sign-off counts. @example ["human:jjloneman"] */
  signers: readonly string[];
};

/**
 * Run `okf dashboard`: read its argument and config, then keep the issue
 * with the job's environment and `fetch`.
 */
export function runDashboardCommand(params: CommandParams): Promise<ExitCode> {
  const { args, output } = params;

  return runParsedCommand({
    args,
    buildContext: () => buildDashboardContext(params),
    output,
    parse: parseDashboardArgs,
    run: async ({ context, options }) => {
      // Loaded only for this command, so no other command loads Octokit.
      const { runDashboard } = await import("../dashboard.ts");

      return runDashboard({
        context: context.bundles,
        displayNames: context.displayNames,
        env: process.env,
        fetch: globalThis.fetch,
        hasBoxes: options.hasBoxes,
        isDryRun: options.isDryRun,
        output,
        signers: context.signers,
      });
    },
    usage: DASHBOARD_USAGE,
  });
}

/**
 * Resolve the bundles `okf.bundles` names and the signers, or say what the
 * config lacks.
 */
function buildDashboardContext(
  params: Pick<CommandParams, "cwd" | "output">
): Outcome<DashboardContext> {
  const bundles = buildBundleContext({ ...params, bundles: undefined });

  if (!bundles.isOk) {
    return bundles;
  }

  const { files, repoRoot, source } = bundles.value;
  const signers = listSigningActors(files);

  if (!signers.isOk) {
    return signers;
  }

  return signers.value.length === 0
    ? {
        isOk: false,
        reason: `No signer to judge the records by: set ${describeSettings({ join: "or", keys: ["verifiedBy", "signers"], repoRoot, source })}.`,
      }
    : {
        isOk: true,
        value: {
          bundles: bundles.value,
          displayNames: bundles.value.displayNames ?? {},
          signers: signers.value,
        },
      };
}
