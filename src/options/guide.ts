import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";

import { describeError } from "../output.ts";
import { isHelpAsked } from "./shared.ts";

/** What `okf guide`'s arguments asked for: help, the guide, or nothing valid. */
export type ParsedGuideArgs =
  | {
      /**
       * The arguments ask for the guide.
       *
       * @example "guide"
       */
      kind: "guide";
    }
  | Extract<
      ParsedArgs,
      {
        /** The arguments asked for help, or aren't valid. @example "help" */
        kind: "help" | "invalid";
      }
    >;

/** How to call `okf guide`, printed for its `--help` and after a usage error. */
export const GUIDE_USAGE = `usage: okf guide

Prints, as Markdown, the rules for writing and verifying records, each command
and when an agent may run it, and the skills \`okf init\` installs, from the
installed version. It reads and writes nothing.

options:
  --help, -h  print this help`;

/** Read `okf guide`'s arguments, or say why they can't run. */
export function parseGuideArgs(args: readonly string[]): ParsedGuideArgs {
  let parsed: ReturnType<typeof parseGuideCommandLine>;

  try {
    parsed = parseGuideCommandLine(args);
  } catch (error) {
    return isHelpAsked(args)
      ? { kind: "help" }
      : { kind: "invalid", message: describeError(error) };
  }

  const { positionals, values } = parsed;

  if (values.help === true) {
    return { kind: "help" };
  }

  const [extra] = positionals;

  return extra === undefined
    ? { kind: "guide" }
    : {
        kind: "invalid",
        message: `okf guide takes no arguments, but was given ${extra}.`,
      };
}

/**
 * Run `parseArgs` over `okf guide`'s one flag.
 *
 * - It throws on an unknown flag, which the caller turns into a usage error.
 */
function parseGuideCommandLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: { help: { short: "h", type: "boolean" } },
    strict: true,
  });
}
