import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";

import { describeError } from "../output.ts";
import { findBundleFlagProblem, isHelpAsked } from "./shared.ts";

/** The flags and record paths an `okf deprecate` run was given. */
export type DeprecateOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * The producer passed with `--by`, written as `generated.by`.
   *
   * @example "claude-code/claude-opus-5-5"
   */
  by: string;

  /**
   * Record files named on the command line, relative to where it was run.
   *
   * @example `["docs/decisions/old-pin.md"]`
   */
  recordPaths: readonly string[];

  /**
   * The record passed with `--superseded-by`, relative to where the command
   * was run, that replaces them; `undefined` when none was.
   *
   * @example "docs/decisions/spec-pin.md"
   */
  supersededBy: string | undefined;
};

/**
 * How to call `okf deprecate`, printed for its `--help` and after a usage
 * error.
 */
export const DEPRECATE_USAGE = `usage: okf deprecate <record>... --by <producer> [options]

Marks each record \`status: deprecated\`: kept for links and history, but no
longer current. It re-stamps \`generated\`, \`by\` from --by and \`at\` from
the clock, so a signed-off record shows as changed until it's signed off
again. With --superseded-by, it sets \`superseded_by\` to the record that
replaces it, as a path from the bundle root. It never adds or changes
\`verified\`, and writes nothing when any record refuses.

options:
  --by <producer>           who deprecated it, as \`<producer>/<version>\`
  --superseded-by <record>  the record that replaces it, in the same bundle
  --bundle <dir>            a bundle directory the records are in; repeat
                            for more (default: \`okf.bundles\` in
                            package.json)
  --help, -h                print this help`;

/** Read `okf deprecate`'s command line into options, or say why it can't run. */
export function parseDeprecateArgs(
  args: readonly string[]
): ParsedArgs<DeprecateOptions> {
  let parsed: ReturnType<typeof parseDeprecateLine>;

  try {
    parsed = parseDeprecateLine(args);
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
  const { by } = values;
  const supersededBy = values["superseded-by"];

  if (positionals.length === 0) {
    return { kind: "invalid", message: "Name at least one record." };
  }

  if (by === undefined) {
    return { kind: "invalid", message: "okf deprecate needs --by." };
  }

  const problem =
    findBundleFlagProblem(bundles) ??
    (supersededBy === ""
      ? "--superseded-by needs a record, not an empty string."
      : undefined);

  return problem === undefined
    ? {
        kind: "options",
        options: { bundles, by, recordPaths: positionals, supersededBy },
      }
    : { kind: "invalid", message: problem };
}

/**
 * Run `parseArgs` over `okf deprecate`'s flags.
 *
 * - It throws on an unknown flag or a missing value, which the caller turns
 *   into a usage error.
 */
function parseDeprecateLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      bundle: { multiple: true, type: "string" },
      by: { type: "string" },
      help: { short: "h", type: "boolean" },
      "superseded-by": { type: "string" },
    },
    strict: true,
  });
}
