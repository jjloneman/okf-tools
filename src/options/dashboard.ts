import {
  type CommandFlags,
  findNoPathsProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf dashboard` run was given. */
export type DashboardOptions = {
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
export const DASHBOARD_USAGE = `usage: okf dashboard [--dry-run]

Keeps one GitHub issue that lists every record on the checked-out
commit that needs verifying, and why.

- A record is listed when no signer's sign-off holds:
  - no signer has verified it;
  - it changed since a signer verified it;
  - a file it cites changed since it was verified;
  - its newest sign-off is dated ahead of the clock.

- Anyone in okf.verifiedBy or okf.signers in package.json counts as a
  signer.

- The issue opens when a record first needs verifying, closes once none
  does, and opens again the next time one does.

- Don't edit the issue: after an edit, the next run opens a new one and
  closes the old.

It runs in GitHub Actions, as okf-dashboard.yml runs it:

- It reads GITHUB_TOKEN and GITHUB_REPOSITORY. The token needs
  issues: write.

- It needs the full history, so check out with fetch-depth: 0.

It exits 1 when it can't read the repo or GitHub refuses a call, and 0
otherwise.

options:
  --dry-run   print the issue's text, and write nothing to GitHub
  --help, -h  print this help`;

/** `okf dashboard`'s flags, which `readCommandLine` reads. */
const DASHBOARD_FLAGS = {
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
    ? { kind: "options", options: { isDryRun: values["dry-run"] === true } }
    : { kind: "invalid", message: problem };
}
