import type { HookInput } from "./cli/hook.ts";

import { answerRefusal } from "./cli/run-command.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import {
  OKF_USAGE,
  parseCommand,
  type ParsedCommand,
} from "./options/index.ts";
import {
  createOutput,
  describeError,
  type Output,
  type Program,
} from "./output.ts";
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

/** What `dispatch` runs a command with: the run's params, resolved. */
type DispatchParams = {
  /**
   * Where the command's lines go, under the program's prefix.
   *
   * @example `createOutput("okf")`
   */
  output: Output;

  /**
   * The command the package was run as, `okf-verify` when left out.
   *
   * @example "okf"
   */
  program: Program;
} & Omit<RunParams, "program">;

/**
 * Run `okf` or `okf-verify`: read the arguments, then dispatch to a command:
 * `okf check`, `okf config`, `okf dashboard`, `okf deprecate`, `okf diff`,
 * `okf guide`, `okf hook`, `okf index`, `okf init`, `okf leave-draft`,
 * `okf merge-driver`, `okf migrate`, `okf migrate-names`,
 * `okf mv`, `okf new`, `okf review-comments`, `okf sign-off`, `okf spec`,
 * `okf status`, `okf tags`, `okf touch`, or `okf verify`; `okf --version`
 * prints the installed version.
 *
 * - `okf-verify <args>` runs as `okf verify <args>` does, printing under its
 *   own name.
 *
 * - Loads only the command that runs, so a run doesn't pay to load every
 *   other command's code, as `okf merge-driver` would once per conflicted
 *   record.
 *
 * - Never throws; an unexpected error, such as a command's code that fails
 *   to load, prints and ends with exit code `1`.
 *
 * @returns the exit code.
 */
export async function run(params: RunParams): Promise<ExitCode> {
  const { program = "okf-verify" } = params;
  const output = createOutput(program);

  try {
    return await dispatch({ ...params, output, program });
  } catch (error) {
    // Every runner returns its failures, so this is a command's code that
    // failed to load, or a bug; either way the run ends with why.
    output.error(`Couldn't run the command: ${describeError(error)}`);

    return EXIT_CODES.failure;
  }
}

/**
 * Read `okf`'s command, or take `okf-verify` as `okf verify`, then load that
 * command's runner and run it.
 *
 * @returns the exit code.
 */
async function dispatch(params: DispatchParams): Promise<ExitCode> {
  const { args, cwd, input, isInteractive, output, program } = params;
  const parsed: ParsedCommand =
    program === "okf-verify" ? { args, kind: "verify" } : parseCommand(args);

  if (parsed.kind === "help" || parsed.kind === "invalid") {
    return answerRefusal({ output, refusal: parsed, usage: OKF_USAGE });
  }

  if (parsed.kind === "version") {
    output.data(formatVersion());

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "guide") {
    const { runGuide } = await import("./guide.ts");

    return runGuide({ args: parsed.args, output });
  }

  if (parsed.kind === "spec") {
    const { runSpecCommand } = await import("./cli/spec.ts");

    return runSpecCommand({ args: parsed.args, output });
  }

  if (parsed.kind === "init") {
    const { runInit } = await import("./init.ts");

    return runInit({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "diff") {
    const { runDiffCommand } = await import("./cli/diff.ts");

    return runDiffCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "status") {
    const { runStatusCommand } = await import("./cli/status.ts");

    return runStatusCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "index") {
    const { runIndexCommand } = await import("./cli/index-command.ts");

    return runIndexCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "tags") {
    const { runTagsCommand } = await import("./cli/tags.ts");

    return runTagsCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "review-comments") {
    const { runReviewCommentsCommand } =
      await import("./cli/review-comments.ts");

    return runReviewCommentsCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "dashboard") {
    const { runDashboardCommand } = await import("./cli/dashboard.ts");

    return runDashboardCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "sign-off") {
    const { runSignOffCommand } = await import("./cli/sign-off.ts");

    return runSignOffCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "check" || parsed.kind === "format") {
    const { runCheckCommand } = await import("./cli/check.ts");

    return runCheckCommand({
      args: parsed.args,
      cwd,
      isFormat: parsed.kind === "format",
      output,
    });
  }

  if (parsed.kind === "new") {
    const { runNewCommand } = await import("./cli/new.ts");

    return runNewCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "touch") {
    const { runTouchCommand } = await import("./cli/touch.ts");

    return runTouchCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "deprecate") {
    const { runDeprecateCommand } = await import("./cli/deprecate.ts");

    return runDeprecateCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "mv") {
    const { runMvCommand } = await import("./cli/mv.ts");

    return runMvCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "migrate") {
    const { runMigrateCommand } = await import("./cli/migrate.ts");

    return runMigrateCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "migrate-names") {
    const { runMigrateNamesCommand } = await import("./cli/migrate-names.ts");

    return runMigrateNamesCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "hook") {
    const { runHookCommand } = await import("./cli/hook.ts");

    return runHookCommand({ args: parsed.args, input, output });
  }

  if (parsed.kind === "merge-driver") {
    const { runMergeDriverCommand } = await import("./cli/merge-driver.ts");

    return runMergeDriverCommand({ args: parsed.args, output });
  }

  if (parsed.kind === "config") {
    const { runConfigCommand } = await import("./cli/config.ts");

    return runConfigCommand({ args: parsed.args, cwd, output });
  }

  if (parsed.kind === "leave-draft") {
    const { runLeaveDraftCommand } = await import("./cli/leave-draft.ts");

    return runLeaveDraftCommand({
      args: parsed.args,
      cwd,
      isInteractive,
      output,
    });
  }

  // Exhaustive, so a new command can't fall through to verify by accident.
  parsed.kind satisfies "verify";

  const { runVerify } = await import("./cli/verify.ts");

  return runVerify({ args: parsed.args, cwd, isInteractive, output, program });
}
