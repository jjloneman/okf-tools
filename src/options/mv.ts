import type { CommandFlags, ParsedArgs } from "./shared.ts";

import { findBundleFlagProblem, readCommandLine } from "./shared.ts";

/** The flags and paths an `okf mv` run was given. */
export type MvOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * The producer passed with `--by`, written as `generated.by` on each record
   * the move rewrites.
   *
   * @example "claude-code/claude-opus-5-5"
   */
  by: string;

  /**
   * The record to move, relative to where the command was run.
   *
   * @example "docs/decisions/old-name.md"
   */
  from: string;

  /**
   * Whether `--dry-run` asked to print the edits as diffs and write nothing.
   *
   * @example true
   */
  isDryRun: boolean;

  /**
   * Whether `--draft` asked to set each `stable` record the move rewrites back
   * to `status: draft`.
   *
   * @example true
   */
  shouldDraft: boolean;

  /**
   * Where to move it, relative to where the command was run: a new record
   * path, or a folder that keeps its file name.
   *
   * @example "docs/decisions/sub/new-name.md"
   */
  to: string;
};

/** How to call `okf mv`, printed for its `--help` and after a usage error. */
export const MV_USAGE = `usage: okf mv <record> <to> --by <producer> [options]

- Moves a record to a new path in the same bundle, and rewrites every link
  to it in the bundles, and its own links when it changes folders.

  - It moves the record with \`git mv\` when git tracks it.

  - It syncs the index that listed it and the one that will, as okf index
    does.

  - <to> may be a folder, which keeps the record's file name.

- It re-stamps \`generated\` on each record whose text it changes, \`by\`
  from --by and \`at\` from the clock, so a signed-off record shows as
  changed until it's signed off again. A record it only moves keeps its
  stamp.

- It lists links to the record from files outside the bundles, such as a
  README, for you to fix.

- It writes nothing when any file refuses, never adds or changes
  \`verified\`, and commits nothing.

options:
  --by <producer>  who moved it, as \`<producer>/<version>\`
  --draft          set each \`stable\` record it rewrites back to draft
  --dry-run        print each edit as a diff, and write nothing
  --bundle <dir>   a bundle directory the record is in; repeat for more
                   (default: \`okf.bundles\` in package.json)
  --help, -h       print this help`;

/** `okf mv`'s flags, which `readCommandLine` reads. */
const MV_FLAGS = {
  bundle: { multiple: true, type: "string" },
  by: { type: "string" },
  draft: { type: "boolean" },
  "dry-run": { type: "boolean" },
  help: { short: "h", type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf mv`'s command line into options, or say why it can't run. */
export function parseMvArgs(args: readonly string[]): ParsedArgs<MvOptions> {
  const read = readCommandLine({ args, flags: MV_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const bundles = values.bundle ?? [];
  const { by } = values;
  const [from, to] = positionals;

  if (from === undefined || to === undefined || positionals.length > 2) {
    return {
      kind: "invalid",
      message: "Name the record to move, then where to move it.",
    };
  }

  if (by === undefined) {
    return { kind: "invalid", message: "okf mv needs --by." };
  }

  const problem = findBundleFlagProblem(bundles);

  return problem === undefined
    ? {
        kind: "options",
        options: {
          bundles,
          by,
          from,
          isDryRun: values["dry-run"] === true,
          shouldDraft: values.draft === true,
          to,
        },
      }
    : { kind: "invalid", message: problem };
}
