import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";

import { describeError } from "../output.ts";
import { findBundlesProblem, isHelpAsked } from "./shared.ts";

/** The flags an `okf index` run was given. */
export type IndexOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * Whether `--check` asked only to report the indexes out of date, writing
   * nothing.
   *
   * @example true
   */
  isCheck: boolean;
};

/** How to call `okf index`, printed for `--help` and after a usage error. */
export const INDEX_USAGE = `usage: okf index [options]

Rewrites each list line in a bundle's index.md files that links to a record
from that record's title and description, sorted by title, adds a line for
each record no line lists, and drops one whose record is gone. Between
\`<!-- tag-index:start -->\` and \`<!-- tag-index:end -->\` it lists every tag
with its records. Everything else in the file is kept as written.

options:
  --bundle <dir>  a bundle directory to sync; repeat for more
                  (default: \`okf.bundles\` in package.json)
  --check         write nothing; fail when an index is out of date
  --help, -h      print this help`;

/** Read `okf index`'s command line into options, or say why it can't run. */
export function parseIndexArgs(
  args: readonly string[]
): ParsedArgs<IndexOptions> {
  let parsed: ReturnType<typeof parseIndexLine>;

  try {
    parsed = parseIndexLine(args);
  } catch (error) {
    // Asking for help is never a usage error, even beside a flag that is.
    return isHelpAsked(args)
      ? { kind: "help" }
      : { kind: "invalid", message: describeError(error) };
  }

  const { positionals, values } = parsed;

  if (values.help === true) {
    return { kind: "help" };
  }

  const problem = findBundlesProblem({
    bundles: values.bundle ?? [],
    command: "okf index",
    positionals,
  });

  return problem === undefined
    ? {
        kind: "options",
        options: {
          bundles: values.bundle ?? [],
          isCheck: values.check === true,
        },
      }
    : { kind: "invalid", message: problem };
}

/**
 * Run `parseArgs` over `okf index`'s flags.
 *
 * - It throws on an unknown flag or a missing value, which the caller turns
 *   into a usage error.
 */
function parseIndexLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      bundle: { multiple: true, type: "string" },
      check: { type: "boolean" },
      help: { short: "h", type: "boolean" },
    },
    strict: true,
  });
}
