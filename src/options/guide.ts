import type { CommandFlags, ParsedArgsRefusal } from "./shared.ts";

import { findNoPathsProblem, readCommandLine } from "./shared.ts";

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
  | ParsedArgsRefusal;

/** How to call `okf guide`, printed for its `--help` and after a usage error. */
export const GUIDE_USAGE = `usage: okf guide

Prints, as Markdown, the rules for writing and verifying records, each command
and when an agent may run it, and the skills \`okf init\` installs, from the
installed version. It reads and writes nothing.

options:
  --help, -h  print this help`;

/** `okf guide`'s one flag, which `readCommandLine` reads. */
const GUIDE_FLAGS = {
  help: { short: "h", type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf guide`'s arguments, or say why they can't run. */
export function parseGuideArgs(args: readonly string[]): ParsedGuideArgs {
  const read = readCommandLine({ args, flags: GUIDE_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const problem = findNoPathsProblem({
    command: "okf guide",
    positionals: read.line.positionals,
  });

  return problem === undefined
    ? { kind: "guide" }
    : { kind: "invalid", message: problem };
}
