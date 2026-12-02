import { parseArgs } from "node:util";

import type { Outcome } from "../outcome.ts";
import type { ParsedArgs } from "./shared.ts";

import { findBundleFlagProblem, readCommandLine } from "./shared.ts";

/** Which records `okf status` lists; with none, it lists them all. */
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** How `okf status` prints its report. */
export type StatusFormat = (typeof STATUS_FORMATS)[number];

/** The flags and record paths an `okf status` run was given. */
export type StatusOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * The actor passed with `--by`, whose sign-off counts, which overrides
   * `okf.verifiedBy`.
   *
   * @example "human:jjloneman"
   */
  by: string | undefined;

  /**
   * The filters passed, in the order `STATUS_FILTERS` lists them; a record
   * matching any of them is listed.
   *
   * @example `["draft", "stale"]`
   */
  filters: readonly StatusFilter[];

  /**
   * How to print the report, from `--format`.
   *
   * @example "json"
   */
  format: StatusFormat;

  /**
   * Record files named on the command line, relative to where it was run;
   * empty means every record in the bundles.
   *
   * @example `["docs/decisions/package-promise.md"]`
   */
  recordPaths: readonly string[];
};

/** The filters `okf status` takes, each a flag of the same name. */
export const STATUS_FILTERS = ["changed", "draft", "stale"] as const;

/** The formats `okf status --format` takes; `text` is the default. */
export const STATUS_FORMATS = ["json", "text"] as const;

/** How to call `okf status`, printed for `--help` and after a usage error. */
export const STATUS_USAGE = `usage: okf status [options] [<record>...]

Lists every record's trust state: changed since its sign-off, draft, never
signed off, stale, or settled. It writes nothing, and exits 0 whatever it
finds. Name records to list only those.

options:
  --bundle <dir>     a bundle directory to scan; repeat for more
                     (default: \`okf.bundles\` in package.json)
  --by <actor>       whose sign-off counts
                     (default: \`okf.verifiedBy\` in package.json)
  --changed          only records changed since their sign-off
  --draft            only records with \`status: draft\`
  --stale            only records past their \`stale_after\`
  --format <format>  text (the default) or json
  --help, -h         print this help

Filters add up: a record that matches any of them is listed.`;

/** Read `okf status`'s command line into options, or say why it can't run. */
export function parseStatusArgs(
  args: readonly string[]
): ParsedArgs<StatusOptions> {
  const read = readCommandLine({ args, parse: parseStatusLine });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const bundles = values.bundle ?? [];
  const problem = findBundleFlagProblem(bundles);

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  const format = readStatusFormat(values.format);

  if (!format.isOk) {
    return { kind: "invalid", message: format.reason };
  }

  return {
    kind: "options",
    options: {
      bundles,
      by: values.by,
      filters: STATUS_FILTERS.filter((filter) => values[filter] === true),
      format: format.value,
      recordPaths: positionals,
    },
  };
}

/**
 * Read a `--format` value, `text` when none was passed, for `okf status` and
 * the commands that take its formats.
 */
export function readStatusFormat(
  format: string | undefined
): Outcome<StatusFormat> {
  const value = format ?? "text";

  return isStatusFormat(value)
    ? { isOk: true, value }
    : {
        isOk: false,
        reason: `--format takes ${STATUS_FORMATS.join(" or ")}, not "${value}".`,
      };
}

/** Whether a `--format` value is one `okf status` prints. */
function isStatusFormat(format: string): format is StatusFormat {
  return STATUS_FORMATS.some((known) => known === format);
}

/**
 * Run `parseArgs` over `okf status`'s flags.
 *
 * - It throws on an unknown flag or a missing value, which `readCommandLine`
 *   turns into a usage error.
 */
function parseStatusLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      bundle: { multiple: true, type: "string" },
      by: { type: "string" },
      changed: { type: "boolean" },
      draft: { type: "boolean" },
      format: { type: "string" },
      help: { short: "h", type: "boolean" },
      stale: { type: "boolean" },
    },
    strict: true,
  });
}
