import type { RequestedPaths } from "../sign-off-plan.ts";

import {
  type CommandFlags,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What `okf leave-draft` was asked to do. */
export type LeaveDraftOptions = {
  /**
   * Whether `--dry-run` asked to make every read and print the comment, and
   * post nothing.
   *
   * @example true
   */
  isDryRun: boolean;

  /** Whether `--yes` asked for a run with no prompts. @example true */
  isYes: boolean;

  /**
   * The pull request `--pr` names, or `undefined` for the branch's.
   *
   * @example 147
   */
  pr: number | undefined;

  /**
   * The records named, from the repo root, `all`, or `undefined` when the
   * prompt picks them.
   *
   * @example ["docs/decisions/a.md"]
   */
  requested: RequestedPaths | undefined;
};

/**
 * How to call `okf leave-draft`, printed for `--help` and after a usage error.
 */
export const LEAVE_DRAFT_USAGE = `usage: okf leave-draft [options]
       okf leave-draft --yes (all | <record>...) [options]

Leaves a pull request's drafts as drafts on purpose, so it can merge with
them: it posts a /okf leave-draft comment on the pull request, as you, with
GitHub's gh CLI, and okf-sign-off.yml answers it. Without --yes it asks
which drafts, in a terminal.

options:
  --yes, -y       run with no prompts; needs all or record paths
  all             with --yes: every draft the sign-off comment lists
  <record>        with --yes: a draft by its path from the repo root, as
                  the sign-off comment lists it
  --pr <number>   the pull request (default: the current branch's open one)
  --dry-run       with --yes: make every check, print the comment, and
                  post nothing
  --help, -h      print this help

An agent runs --yes only when the person asks it to, naming the records
they chose, and passes all only when they asked for every draft;
\`okf guide\` prints the rules.`;

/** `okf leave-draft`'s flags, which `readCommandLine` reads. */
const LEAVE_DRAFT_FLAGS = {
  "dry-run": { type: "boolean" },
  help: { short: "h", type: "boolean" },
  pr: { type: "string" },
  yes: { short: "y", type: "boolean" },
} as const satisfies CommandFlags;

/** A pull request's number: a positive whole number with no leading zero. */
const PR_NUMBER = /^[1-9]\d*$/u;

/** Read `okf leave-draft`'s command line, or say why it can't run. */
export function parseLeaveDraftArgs(
  args: readonly string[]
): ParsedArgs<LeaveDraftOptions> {
  const read = readCommandLine({ args, flags: LEAVE_DRAFT_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const isDryRun = values["dry-run"] === true;
  const isYes = values.yes === true;
  const pr = values.pr;
  const hasAll = positionals.some((value) => value.toLowerCase() === "all");

  const problem =
    (pr !== undefined && !PR_NUMBER.test(pr)
      ? "--pr takes a pull request's number, such as 147."
      : undefined) ??
    (hasAll && positionals.length > 1
      ? "Pass all or record paths, not both."
      : undefined) ??
    (!isYes && positionals.length > 0
      ? "all and record paths need --yes; without it, drafts are picked in the prompts."
      : undefined) ??
    (isYes && positionals.length === 0
      ? "--yes needs all or at least one record path."
      : undefined) ??
    (isDryRun && !isYes
      ? "--dry-run needs --yes; without it, the prompts ask before anything is posted."
      : undefined);

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  return {
    kind: "options",
    options: {
      isDryRun,
      isYes,
      pr: pr === undefined ? undefined : Number(pr),
      requested: readRequested({ hasAll, positionals }),
    },
  };
}

/** Read the records named on the command line, `all`, or none. */
function readRequested(params: {
  /** Whether `all` was named. @example false */
  hasAll: boolean;

  /** The positional arguments. @example ["docs/a.md"] */
  positionals: readonly string[];
}): RequestedPaths | undefined {
  const { hasAll, positionals } = params;

  if (hasAll) {
    return "all";
  }

  return positionals.length === 0
    ? undefined
    : [
        ...new Set(
          positionals.map((value) => value.replace(/^(?:\.\/)+/u, ""))
        ),
      ];
}
