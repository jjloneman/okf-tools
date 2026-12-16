import {
  type CommandFlags,
  findBundleFlagProblem,
  findRecordPathsProblem,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** The flags and record paths an `okf touch` run was given. */
export type TouchOptions = {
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
   * @example `["docs/decisions/package-promise.md"]`
   */
  recordPaths: readonly string[];

  /**
   * Whether `--draft` asked to set a `stable` record, or one with no
   * `status`, back to `draft`.
   *
   * @example true
   */
  shouldDraft: boolean;
};

/** How to call `okf touch`, printed for `--help` and after a usage error. */
export const TOUCH_USAGE = `usage: okf touch <record>... --by <producer> [--draft] [options]

Re-stamps each record's \`generated\` after you change its text: \`by\` from
--by, and \`at\` from the clock, never a typed time. It changes nothing else,
so a signed-off record shows as changed until it's signed off again. It
never adds or changes \`verified\`, takes out any reason an earlier re-stamp
wrote, and writes nothing when any record refuses.

When only a file a record cites changed, don't re-stamp it: okf verify
signs it off again.

options:
  --by <producer>  who edited it: \`<producer>/<version>\` for a tool or an
                   agent, or \`human:<id>\` for a person
  --draft          set a \`stable\` record, or one with no \`status\`, back
                   to \`status: draft\`
  --dry-run        print each edit as a diff, and write nothing
  --bundle <dir>   a bundle directory the records are in; repeat for more
                   (default: \`okf.bundles\` in package.json)
  --help, -h       print this help`;

/** What `okf touch` says to a `--reason`, which it no longer takes. */
const REASON_REMOVED =
  "okf touch takes no --reason. Re-stamp a record only when you change its text; when only a file it cites changed, leave it, and the person signs it off again with okf verify.";

/** `okf touch`'s flags, which `readCommandLine` reads. */
const TOUCH_FLAGS = {
  bundle: { multiple: true, type: "string" },
  by: { type: "string" },
  draft: { type: "boolean" },
  "dry-run": { type: "boolean" },
  help: { short: "h", type: "boolean" },
  reason: { type: "string" },
} as const satisfies CommandFlags;

/** Read `okf touch`'s command line into options, or say why it can't run. */
export function parseTouchArgs(
  args: readonly string[]
): ParsedArgs<TouchOptions> {
  const read = readCommandLine({ args, flags: TOUCH_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const bundles = values.bundle ?? [];
  const { by } = values;

  const pathsProblem = findRecordPathsProblem(positionals);

  if (pathsProblem !== undefined) {
    return { kind: "invalid", message: pathsProblem };
  }

  if (by === undefined) {
    return { kind: "invalid", message: "okf touch needs --by." };
  }

  // Still read, so a script or an agent passing it learns what to do.
  if (values.reason !== undefined) {
    return { kind: "invalid", message: REASON_REMOVED };
  }

  const problem = findBundleFlagProblem(bundles);

  return problem === undefined
    ? {
        kind: "options",
        options: {
          bundles,
          by,
          isDryRun: values["dry-run"] === true,
          recordPaths: positionals,
          shouldDraft: values.draft === true,
        },
      }
    : { kind: "invalid", message: problem };
}
