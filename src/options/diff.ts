import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";
import type { CliOptions } from "./verify.ts";

import {
  findBundleFlagProblem,
  findRecordPathsProblem,
  readCommandLine,
} from "./shared.ts";

/** The flags and record paths `okf diff` was given. */
export type DiffOptions = Pick<CliOptions, "bundles" | "by" | "recordPaths">;

/** How to call `okf diff`, printed for its `--help` and after a usage error. */
export const DIFF_USAGE = `usage: okf diff [options] <record>...

Prints what changed in each record since the signer last signed it off: the
diff from the commit that set their \`verified.at\` to the file on disk, or
the whole record when no commit did. It changes nothing.

options:
  --bundle <dir>  a bundle directory the records are in; repeat for more
                  (default: \`okf.bundles\` in package.json)
  --by <actor>    whose sign-off to diff from
                  (default: \`okf.verifiedBy\` in package.json)
  --help, -h      print this help`;

/** Read `okf diff`'s arguments into options, or say why they can't run. */
export function parseDiffArgs(
  args: readonly string[]
): ParsedArgs<DiffOptions> {
  const read = readCommandLine({ args, parse: parseDiffCommandLine });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const options: DiffOptions = {
    bundles: values.bundle ?? [],
    by: values.by,
    recordPaths: positionals,
  };

  const problem =
    findBundleFlagProblem(options.bundles) ??
    findRecordPathsProblem(positionals);

  return problem === undefined
    ? { kind: "options", options }
    : { kind: "invalid", message: problem };
}

/**
 * Run `parseArgs` over `okf diff`'s flags.
 *
 * - It throws on an unknown flag or a missing value, which `readCommandLine`
 *   turns into a usage error.
 */
function parseDiffCommandLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      bundle: { multiple: true, type: "string" },
      by: { type: "string" },
      help: { short: "h", type: "boolean" },
    },
    strict: true,
  });
}
