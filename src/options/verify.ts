import { DateTime, Duration } from "luxon";

import {
  type CommandFlags,
  findBundleFlagProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** The flags and record paths a run was given. */
export type CliOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions", "docs/references"]`
   */
  bundles: readonly string[];

  /**
   * The actor passed with `--by`, which overrides `okf.verifiedBy`.
   *
   * @example "human:jjloneman"
   */
  by: string | undefined;

  /**
   * Whether `--changed` asked for every changed record needing a sign-off.
   *
   * @example true
   */
  isChanged: boolean;

  /**
   * Whether `--dry-run` asked to make every check, print the edits as diffs,
   * and write and commit nothing.
   *
   * @example true
   */
  isDryRun: boolean;

  /**
   * Whether `--revoke` asked to take the signer's own sign-off out of the
   * named records, rather than add one.
   *
   * @example true
   */
  isRevoke: boolean;

  /**
   * Whether `--yes` asked for a run with no prompts.
   *
   * @example true
   */
  isYes: boolean;

  /**
   * Record files named on the command line, relative to where it was run.
   *
   * @example `["docs/decisions/package-promise.md"]`
   */
  recordPaths: readonly string[];

  /**
   * Whether to commit the verified files; `--no-commit` turns it off.
   *
   * @example true
   */
  shouldCommit: boolean;

  /**
   * How long a sign-off holds, from `--stale-in`, as an ISO 8601 duration;
   * each record signed off gets a `stale_after` that far past its sign-off.
   * `undefined` leaves any `stale_after` as it is.
   *
   * @example "P90D"
   */
  staleIn: string | undefined;
};

/** The name the verify command is called by: under `okf`, or as its alias. */
export type VerifyCommand = "okf-verify" | "okf verify";

/**
 * How to call the verify command, printed for `--help` and after a usage
 * error, under the name it was called by.
 */
export function formatVerifyUsage(command: VerifyCommand): string {
  return `usage: ${command} [options]
       ${command} --yes (--changed | <record>...) [options]
       ${command} --yes --revoke <record>... [options]

Marks OKF records \`status: stable\` with a \`verified\` entry, then commits
just those files. Without --yes it asks which records, in a terminal.

options:
  --bundle <dir>  a bundle directory to scan; repeat for more
                  (default: \`okf.bundles\` in package.json)
  --by <actor>    who signs off (default: \`okf.verifiedBy\` in package.json)
  --yes, -y       run with no prompts; needs --changed or record paths
  --changed       with --yes: every changed record still needing a sign-off
  --no-commit     edit the files but leave committing to you
  --stale-in <duration>
                  set each record's \`stale_after\` that long after its
                  sign-off, as an ISO 8601 duration such as P90D or P6M
  --revoke        with --yes and record paths: take your own sign-off out
                  of each record, and set \`stable\`, or no \`status\`,
                  back to \`draft\` unless another sign-off still holds;
                  other people's sign-offs stay
  --dry-run       with --yes: print each edit as a diff, and write and
                  commit nothing
  --help, -h      print this help

An agent runs --yes only when the person asks it to, naming the files they
approved, and passes --changed only when they asked for every changed
record; \`okf guide\` prints the rules.`;
}

/** The verify command's flags, which `readCommandLine` reads. */
const VERIFY_FLAGS = {
  bundle: { multiple: true, type: "string" },
  by: { type: "string" },
  changed: { type: "boolean" },
  "dry-run": { type: "boolean" },
  help: { short: "h", type: "boolean" },
  "no-commit": { type: "boolean" },
  revoke: { type: "boolean" },
  "stale-in": { type: "string" },
  yes: { short: "y", type: "boolean" },
} as const satisfies CommandFlags;

/** Read the command line into options, or say why it can't run. */
export function parseCliArgs(args: readonly string[]): ParsedArgs {
  const read = readCommandLine({ args, flags: VERIFY_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const options: CliOptions = {
    bundles: values.bundle ?? [],
    by: values.by,
    isChanged: values.changed === true,
    isDryRun: values["dry-run"] === true,
    isRevoke: values.revoke === true,
    isYes: values.yes === true,
    recordPaths: positionals,
    shouldCommit: values["no-commit"] !== true,
    staleIn: values["stale-in"],
  };

  const problem =
    findBundleFlagProblem(options.bundles) ??
    findRevokeProblem(options) ??
    findSelectionProblem(options) ??
    findDryRunProblem(options) ??
    findStaleInProblem(options.staleIn);

  return problem === undefined
    ? { kind: "options", options }
    : { kind: "invalid", message: problem };
}

/**
 * Check that `--dry-run` comes with `--yes`: the prompts already ask before
 * anything is written, and a dry run is for the records named or changed.
 *
 * @returns the problem, or `undefined` when there is none.
 */
function findDryRunProblem(options: CliOptions): string | undefined {
  const { isDryRun, isYes } = options;

  return isDryRun && !isYes
    ? "--dry-run needs --yes; without it, the prompts ask before anything is written."
    : undefined;
}

/**
 * Check that `--revoke` comes with `--yes` and record paths, and without
 * `--changed` or `--stale-in`.
 *
 * - Revoking is for records the person names, so it never takes `--changed`
 *   and has no prompts.
 *
 * @returns the problem, or `undefined` when there is none or no `--revoke`.
 */
function findRevokeProblem(options: CliOptions): string | undefined {
  const { isChanged, isRevoke, isYes, recordPaths, staleIn } = options;

  if (!isRevoke) {
    return undefined;
  }

  if (isChanged) {
    return "--revoke takes the record paths to revoke, not --changed.";
  }

  if (staleIn !== undefined) {
    return "--stale-in dates a sign-off, so it doesn't go with --revoke.";
  }

  return isYes && recordPaths.length > 0
    ? undefined
    : "--revoke needs --yes and at least one record path.";
}

/**
 * Check that `--yes`, `--changed`, and record paths come in a combination that
 * selects records exactly one way.
 *
 * - `--yes` alone selects nothing, so it can't verify everything by accident.
 *
 * @returns the problem, or `undefined` when the combination is valid.
 */
function findSelectionProblem(options: CliOptions): string | undefined {
  const { isChanged, isYes, recordPaths } = options;
  const hasPaths = recordPaths.length > 0;

  if (isChanged && hasPaths) {
    return "Pass --changed or record paths, not both.";
  }

  if (!isYes && (isChanged || hasPaths)) {
    return "--changed and record paths need --yes; without it, records are picked in the prompts.";
  }

  if (isYes && !isChanged && !hasPaths) {
    return "--yes needs --changed or at least one record path.";
  }

  return undefined;
}

/**
 * Check `--stale-in`: an ISO 8601 duration, such as `P90D`, of a second or
 * more that goes forward, and lands within the four-digit years a record's
 * times are written in.
 *
 * @returns the problem, or `undefined` when there is none or no flag.
 */
function findStaleInProblem(staleIn: string | undefined): string | undefined {
  if (staleIn === undefined) {
    return undefined;
  }

  const duration = Duration.fromISO(staleIn);

  // A sum past what a date can hold reads its year as NaN, which fails the
  // comparison too.
  const isWritable =
    duration.isValid &&
    Object.values(duration.toObject()).every((amount) => amount >= 0) &&
    duration.toMillis() >= 1000 &&
    DateTime.utc().plus(duration).year <= 9999;

  return isWritable
    ? undefined
    : `--stale-in ${JSON.stringify(staleIn)} isn't an ISO 8601 duration from a second to the year 9999, such as P90D or P6M.`;
}
