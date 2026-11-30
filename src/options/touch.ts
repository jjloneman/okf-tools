import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";

import { describeError } from "../output.ts";
import {
  findBundleFlagProblem,
  findTextProblem,
  isHelpAsked,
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
   * Why the records were re-stamped, passed with `--reason`; `undefined`
   * takes out any reason an earlier re-stamp wrote.
   *
   * @example "re-checked against the v0.3 spec, which moved"
   */
  reason: string | undefined;

  /**
   * Record files named on the command line, relative to where it was run.
   *
   * @example `["docs/decisions/package-promise.md"]`
   */
  recordPaths: readonly string[];

  /**
   * Whether `--draft` asked to set a `stable` record back to `draft`.
   *
   * @example true
   */
  shouldDraft: boolean;
};

/** How to call `okf touch`, printed for `--help` and after a usage error. */
export const TOUCH_USAGE = `usage: okf touch <record>... --by <producer> [--draft] [options]

Re-stamps each record's \`generated\` after an edit: \`by\` from --by, and
\`at\` from the clock, never a typed time. It changes nothing else, so a
signed-off record shows as changed until it's signed off again. It never
adds or changes \`verified\`, and writes nothing when any record refuses.

options:
  --by <producer>  who edited it, as \`<producer>/<version>\`
  --draft          set a \`stable\` record back to \`status: draft\`
  --reason <why>   say why, as \`x-okf-restamp-reason\`, which okf check
                   quotes and okf verify takes out; without it, any old
                   reason is taken out
  --bundle <dir>   a bundle directory the records are in; repeat for more
                   (default: \`okf.bundles\` in package.json)
  --help, -h       print this help`;

/** Read `okf touch`'s command line into options, or say why it can't run. */
export function parseTouchArgs(
  args: readonly string[]
): ParsedArgs<TouchOptions> {
  let parsed: ReturnType<typeof parseTouchLine>;

  try {
    parsed = parseTouchLine(args);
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
  const { by, reason } = values;

  if (positionals.length === 0) {
    return { kind: "invalid", message: "Name at least one record." };
  }

  if (by === undefined) {
    return { kind: "invalid", message: "okf touch needs --by." };
  }

  const problem =
    findBundleFlagProblem(bundles) ??
    findTextProblem({ "--reason": reason === undefined ? [] : [reason] });

  return problem === undefined
    ? {
        kind: "options",
        options: {
          bundles,
          by,
          reason,
          recordPaths: positionals,
          shouldDraft: values.draft === true,
        },
      }
    : { kind: "invalid", message: problem };
}

/**
 * Run `parseArgs` over `okf touch`'s flags.
 *
 * - It throws on an unknown flag or a missing value, which the caller turns
 *   into a usage error.
 */
function parseTouchLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      bundle: { multiple: true, type: "string" },
      by: { type: "string" },
      draft: { type: "boolean" },
      help: { short: "h", type: "boolean" },
      reason: { type: "string" },
    },
    strict: true,
  });
}
