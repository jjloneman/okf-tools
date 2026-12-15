import {
  type CommandFlags,
  findBundleFlagProblem,
  findRecordPathsProblem,
  findTextProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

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
   * Whether `--dry-run` asked to print the edits as diffs and write nothing.
   *
   * @example true
   */
  isDryRun: boolean;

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
  --by <producer>           who deprecated it: \`<producer>/<version>\` for a
                            tool or an agent, or \`human:<id>\` for a
                            person
  --superseded-by <record>  the record that replaces it, in the same bundle
  --dry-run                 print each edit as a diff, and write nothing
  --bundle <dir>            a bundle directory the records are in; repeat
                            for more (default: \`okf.bundles\` in
                            package.json)
  --help, -h                print this help`;

/** `okf deprecate`'s flags, which `readCommandLine` reads. */
const DEPRECATE_FLAGS = {
  bundle: { multiple: true, type: "string" },
  by: { type: "string" },
  "dry-run": { type: "boolean" },
  help: { short: "h", type: "boolean" },
  "superseded-by": { type: "string" },
} as const satisfies CommandFlags;

/**
 * Read `okf deprecate`'s command line into options, or say why it can't run.
 */
export function parseDeprecateArgs(
  args: readonly string[]
): ParsedArgs<DeprecateOptions> {
  const read = readCommandLine({ args, flags: DEPRECATE_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const bundles = values.bundle ?? [];
  const { by } = values;
  const supersededBy = values["superseded-by"];

  const pathsProblem = findRecordPathsProblem(positionals);

  if (pathsProblem !== undefined) {
    return { kind: "invalid", message: pathsProblem };
  }

  if (by === undefined) {
    return { kind: "invalid", message: "okf deprecate needs --by." };
  }

  const problem =
    findBundleFlagProblem(bundles) ??
    findTextProblem({
      "--superseded-by": supersededBy === undefined ? [] : [supersededBy],
    });

  return problem === undefined
    ? {
        kind: "options",
        options: {
          bundles,
          by,
          isDryRun: values["dry-run"] === true,
          recordPaths: positionals,
          supersededBy,
        },
      }
    : { kind: "invalid", message: problem };
}
