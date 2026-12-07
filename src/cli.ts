import type { HookInput } from "./cli/hook.ts";
import type { ExitCode } from "./exit-codes.ts";
import type { Program } from "./output.ts";

import { runCheckCommand } from "./cli/check.ts";
import { runDeprecateCommand } from "./cli/deprecate.ts";
import { runDiffCommand } from "./cli/diff.ts";
import { runHookCommand } from "./cli/hook.ts";
import { runIndexCommand } from "./cli/index-command.ts";
import { runMergeDriverCommand } from "./cli/merge-driver.ts";
import { runMigrateCommand } from "./cli/migrate.ts";
import { runMvCommand } from "./cli/mv.ts";
import { runNewCommand } from "./cli/new.ts";
import { runReviewCommentsCommand } from "./cli/review-comments.ts";
import { runSignOffCommand } from "./cli/sign-off.ts";
import { runStatusCommand } from "./cli/status.ts";
import { runTagsCommand } from "./cli/tags.ts";
import { runTouchCommand } from "./cli/touch.ts";
import { runVerify } from "./cli/verify.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { runGuide } from "./guide.ts";
import { runInit } from "./init.ts";
import { OKF_USAGE, parseCommand } from "./options/index.ts";
import { createOutput } from "./output.ts";
import { formatVersion } from "./version.ts";

/** What a run of the CLI is given by the process that starts it. */
export type RunParams = {
  /**
   * The command-line arguments, without `node` and the script.
   *
   * @example `["--yes", "--changed"]`
   */
  args: readonly string[];

  /**
   * The directory the command was run from, in any spelling the file system
   * resolves to it: through a symlink, or in another case or Unicode form
   * where the disk accepts one.
   *
   * @example "/repo"
   */
  cwd: string;

  /**
   * The process's stdin, which only `okf hook` reads; empty when left out.
   *
   * @example `process.stdin`
   */
  input?: HookInput | undefined;

  /**
   * Whether stdin and stdout are both a terminal, so prompts can run.
   *
   * @example true
   */
  isInteractive: boolean;

  /**
   * The command the package was run as: `okf`, which takes a command as its
   * first argument, or the `okf-verify` alias for `okf verify`; leaving it out
   * runs as `okf-verify`.
   *
   * @example "okf"
   */
  program?: Program;
};

/**
 * Run `okf` or `okf-verify`: read the arguments, then dispatch to a command:
 * `okf check`, `okf deprecate`, `okf diff`, `okf guide`, `okf hook`,
 * `okf index`, `okf init`, `okf merge-driver`, `okf migrate`, `okf mv`,
 * `okf new`, `okf review-comments`, `okf sign-off`, `okf status`,
 * `okf tags`, `okf touch`, or `okf verify`; `okf --version` prints the
 * installed version.
 *
 * - `okf-verify <args>` runs as `okf verify <args>` does, printing under its
 *   own name.
 *
 * - Never throws; an unexpected error prints and ends with exit code `1`.
 *
 * @returns the exit code.
 */
export async function run(params: RunParams): Promise<ExitCode> {
  const { args, cwd, input, isInteractive, program = "okf-verify" } = params;
  const output = createOutput(program);

  if (program === "okf-verify") {
    return runVerify({ args, cwd, isInteractive, output, program });
  }

  const parsed = parseCommand(args);

  if (parsed.kind === "help") {
    output.info(OKF_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${OKF_USAGE}`);

    return EXIT_CODES.failure;
  }

  if (parsed.kind === "version") {
    output.data(formatVersion());

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "guide") {
    return runGuide({ args: parsed.args, output });
  }

  if (parsed.kind === "init") {
    return runInit({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "diff") {
    return runDiffCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "status") {
    return runStatusCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "index") {
    return runIndexCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "tags") {
    return runTagsCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "review-comments") {
    return runReviewCommentsCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "sign-off") {
    return runSignOffCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "check" || parsed.kind === "format") {
    return runCheckCommand({
      args: parsed.args,
      cwd,
      isFormat: parsed.kind === "format",
      output,
    });
  }

  if (parsed.kind === "new") {
    return runNewCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "touch") {
    return runTouchCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "deprecate") {
    return runDeprecateCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "mv") {
    return runMvCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "migrate") {
    return runMigrateCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "hook") {
    return runHookCommand({ args: parsed.args, input, output });
  }

  if (parsed.kind === "merge-driver") {
    return runMergeDriverCommand({ args: parsed.args, output });
  }

  return runVerify({ args: parsed.args, cwd, isInteractive, output, program });
}
