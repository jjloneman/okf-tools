import type { CommandFlags, ParsedArgsRefusal } from "./shared.ts";

import { findNoPathsProblem, readCommandLine } from "./shared.ts";

/** What `okf hook`'s arguments asked for: help, a run, or nothing valid. */
export type ParsedHookArgs =
  | {
      /**
       * The arguments ask for a run on the JSON on stdin.
       *
       * @example "hook"
       */
      kind: "hook";
    }
  | ParsedArgsRefusal;

/** How to call `okf hook`, printed for its `--help` and after a usage error. */
export const HOOK_USAGE = `usage: okf hook

The Claude Code PostToolUse hook that \`okf init --claude-hook\` adds to
.claude/settings.json. Claude Code runs it after each Edit or Write; you
don't run it yourself.

- It reads the JSON Claude Code sends a hook on stdin, and checks the file
  the tool wrote when okf check reads that file: a Markdown file in a
  bundle that \`okf.bundles\` in package.json lists.

- It shows the agent each error and warning okf check's rules find in that
  file, but the draft notice, and prints nothing when there are none.

- It reports and never blocks: it exits 0, or 1 when it can't read its
  input or the bundles, which Claude Code shows you as a hook error.

- It writes nothing.

options:
  --help, -h  print this help`;

/** `okf hook`'s one flag, which `readCommandLine` reads. */
const HOOK_FLAGS = {
  help: { short: "h", type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf hook`'s arguments, or say why they can't run. */
export function parseHookArgs(args: readonly string[]): ParsedHookArgs {
  const read = readCommandLine({ args, flags: HOOK_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const problem = findNoPathsProblem({
    command: "okf hook",
    positionals: read.line.positionals,
  });

  return problem === undefined
    ? { kind: "hook" }
    : { kind: "invalid", message: problem };
}
