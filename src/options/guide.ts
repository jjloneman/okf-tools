import { parseArgs } from "node:util";

import type { ParsedArgsRefusal } from "./shared.ts";

import { readCommandLine } from "./shared.ts";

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

/** Read `okf guide`'s arguments, or say why they can't run. */
export function parseGuideArgs(args: readonly string[]): ParsedGuideArgs {
  const read = readCommandLine({ args, parse: parseGuideCommandLine });

  if (read.kind !== "line") {
    return read;
  }

  const [extra] = read.line.positionals;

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
 * - It throws on an unknown flag, which `readCommandLine` turns into a usage
 *   error.
 */
function parseGuideCommandLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: { help: { short: "h", type: "boolean" } },
    strict: true,
  });
}
