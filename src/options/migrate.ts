import { parseArgs } from "node:util";

import type { MigrateMode } from "../migrate.ts";
import type { ParsedArgs } from "./shared.ts";

import { findBundlesProblem, readCommandLine } from "./shared.ts";

/** The flags an `okf migrate` run was given. */
export type MigrateOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * What to do with the plans: print them as diffs (the default), apply them
   * with `--write`, or with `--check` only fail when one is needed.
   *
   * @example "dry-run"
   */
  mode: MigrateMode;
};

/** How to call `okf migrate`, printed for `--help` and after a usage error. */
export const MIGRATE_USAGE = `usage: okf migrate [options]

Moves each bundle declared OKF v0.1 or v0.2, or undeclared, to v0.3: it sets
\`okf_version: "0.3"\` in the bundle's root index.md, fills in a missing
\`title\` and \`description\` from its first heading and paragraph, and
rewrites each bare path, in a path field or a Markdown link, that names a
file only from the bundle root to the relative path that names it from its
own file, since v0.3 reads it from there. It never touches \`generated\` or
\`verified\`, so a signed-off record stays signed off.

Without --write it prints each change as a diff and writes nothing. A bundle
with a path that names different files under the two readings, or a newer
\`okf_version\`, is reported and left as it is.

options:
  --bundle <dir>  a bundle directory to migrate; repeat for more
                  (default: \`okf.bundles\` in package.json)
  --write         apply the changes
  --check         write nothing; fail when a bundle still needs migrating
  --help, -h      print this help`;

/** Read `okf migrate`'s command line into options, or say why it can't run. */
export function parseMigrateArgs(
  args: readonly string[]
): ParsedArgs<MigrateOptions> {
  const read = readCommandLine({ args, parse: parseMigrateLine });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const problem =
    findBundlesProblem({
      bundles: values.bundle ?? [],
      command: "okf migrate",
      positionals,
    }) ??
    (values.check === true && values.write === true
      ? "--check writes nothing, so it can't be passed with --write."
      : undefined);

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  let mode: MigrateMode = "dry-run";

  if (values.check === true) {
    mode = "check";
  } else if (values.write === true) {
    mode = "write";
  }

  return { kind: "options", options: { bundles: values.bundle ?? [], mode } };
}

/**
 * Run `parseArgs` over `okf migrate`'s flags.
 *
 * - It throws on an unknown flag or a missing value, which `readCommandLine`
 *   turns into a usage error.
 */
function parseMigrateLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      bundle: { multiple: true, type: "string" },
      check: { type: "boolean" },
      help: { short: "h", type: "boolean" },
      write: { type: "boolean" },
    },
    strict: true,
  });
}
