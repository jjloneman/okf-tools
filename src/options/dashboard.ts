import {
  type CommandFlags,
  findNoPathsProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf dashboard` run was given. */
export type DashboardOptions = {
  /** Whether each row has a box to check, from `--checkbox`. @example true */
  hasBoxes: boolean;

  /**
   * Whether to print the issue's text and write nothing, from `--dry-run`.
   *
   * @example true
   */
  isDryRun: boolean;
};

/**
 * How to call `okf dashboard`, printed for `--help` and after a usage error.
 */
export const DASHBOARD_USAGE = `usage: okf dashboard [--checkbox] [--dry-run]

Keeps one GitHub issue that lists every record on the checked-out
commit that needs verifying, and why.

- A record is listed when no signer's sign-off holds:
  - no signer has verified it;
  - it changed since a signer verified it;
  - a file it cites changed since it was verified;
  - its newest sign-off is dated ahead of the clock.

- Anyone in \`verifiedBy\` or \`signers\` in the okf config counts as a
  signer.

- The issue opens when a record first needs verifying, closes once none
  does, and opens again the next time one does.

- Don't edit the issue: after an edit, the next run opens a new one and
  closes the old.

With --checkbox, each record a sign-off would take has a box:

- A signer checks it to verify that record, and okf sign-off --dashboard
  puts it on one pull request. Checking boxes is the one edit that
  doesn't open a new issue.

- It reads OKF_STANDING and OKF_REFUSED, which that command writes as the
  outputs standing and refused, to list what waits to merge and to
  uncheck what was refused.

It runs in GitHub Actions, as okf-dashboard.yml runs it:

- It reads GITHUB_TOKEN and GITHUB_REPOSITORY. The token needs
  issues: write.

- It needs the full history, so check out with fetch-depth: 0.

It exits 1 when it can't read the repo or GitHub refuses a call, and 0
otherwise.

options:
  --checkbox  add a box to each record, to verify it from the issue
  --dry-run   print the issue's text, and write nothing to GitHub
  --help, -h  print this help`;

/** `okf dashboard`'s flags, which `readCommandLine` reads. */
const DASHBOARD_FLAGS = {
  checkbox: { type: "boolean" },
  "dry-run": { type: "boolean" },
  help: { short: "h", type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf dashboard`'s command line, or say why it can't run. */
export function parseDashboardArgs(
  args: readonly string[]
): ParsedArgs<DashboardOptions> {
  const read = readCommandLine({ args, flags: DASHBOARD_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const problem = findNoPathsProblem({ command: "okf dashboard", positionals });

  return problem === undefined
    ? {
        kind: "options",
        options: {
          hasBoxes: values.checkbox === true,
          isDryRun: values["dry-run"] === true,
        },
      }
    : { kind: "invalid", message: problem };
}
