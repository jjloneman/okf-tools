import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";
import type { StatusFormat } from "./status.ts";

import { findBundlesProblem, readCommandLine } from "./shared.ts";
import { readStatusFormat } from "./status.ts";

/** How `okf tags` prints its report: the formats `okf status` takes. */
export type TagsFormat = StatusFormat;

/** The flags an `okf tags` run was given. */
export type TagsOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * How to print the report, from `--format`.
   *
   * @example "json"
   */
  format: TagsFormat;
};

/** How to call `okf tags`, printed for `--help` and after a usage error. */
export const TAGS_USAGE = `usage: okf tags [options]

Lists every tag in the bundles with how many records carry it, read from
each record's frontmatter. It writes nothing, and exits 0 whatever it finds.

options:
  --bundle <dir>     a bundle directory to scan; repeat for more
                     (default: \`okf.bundles\` in package.json)
  --format <format>  text (the default) or json
  --help, -h         print this help`;

/** Read `okf tags`'s command line into options, or say why it can't run. */
export function parseTagsArgs(
  args: readonly string[]
): ParsedArgs<TagsOptions> {
  const read = readCommandLine({ args, parse: parseTagsLine });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const bundles = values.bundle ?? [];
  const problem = findBundlesProblem({
    bundles,
    command: "okf tags",
    positionals,
  });

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  const format = readStatusFormat(values.format);

  return format.isOk
    ? { kind: "options", options: { bundles, format: format.value } }
    : { kind: "invalid", message: format.reason };
}

/**
 * Run `parseArgs` over `okf tags`' flags.
 *
 * - It throws on an unknown flag or a missing value, which `readCommandLine`
 *   turns into a usage error.
 */
function parseTagsLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      bundle: { multiple: true, type: "string" },
      format: { type: "string" },
      help: { short: "h", type: "boolean" },
    },
    strict: true,
  });
}
