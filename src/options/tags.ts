import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";
import type { StatusFormat } from "./status.ts";

import { describeError } from "../output.ts";
import { findBundlesProblem, isHelpAsked } from "./shared.ts";
import { isStatusFormat, STATUS_FORMATS } from "./status.ts";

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
  let parsed: ReturnType<typeof parseTagsLine>;

  try {
    parsed = parseTagsLine(args);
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

  const bundles = values.bundle ?? [];
  const problem = findBundlesProblem({
    bundles,
    command: "okf tags",
    positionals,
  });

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  const format = values.format ?? "text";

  return isStatusFormat(format)
    ? { kind: "options", options: { bundles, format } }
    : {
        kind: "invalid",
        message: `--format takes ${STATUS_FORMATS.join(" or ")}, not "${format}".`,
      };
}

/**
 * Run `parseArgs` over `okf tags`' flags.
 *
 * - It throws on an unknown flag or a missing value, which the caller turns
 *   into a usage error.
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
