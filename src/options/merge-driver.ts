import { parseArgs } from "node:util";

import type { ParsedArgs } from "./shared.ts";

import { describeError } from "../output.ts";
import { isHelpAsked } from "./shared.ts";

/** The files and labels git passes an `okf merge-driver` run. */
export type MergeDriverOptions = {
  /**
   * The common ancestor's version, git's `%O`.
   *
   * @example ".merge_file_a1b2c3"
   */
  basePath: string;

  /**
   * The labels after the conflict markers, from `--base-label`,
   * `--ours-label` and `--theirs-label`.
   *
   * @example `{ base: "merged common ancestors", ours: "HEAD", theirs: "main" }`
   */
  labels: {
    /** The ancestor's label, git's `%S`. @example "merged common ancestors" */
    base: string;

    /** The current side's label, git's `%X`. @example "HEAD" */
    ours: string;

    /** The other side's label, git's `%Y`. @example "main" */
    theirs: string;
  };

  /**
   * How many characters each conflict marker is, git's `%L`, from
   * `--marker-size`.
   *
   * @example 7
   */
  markerSize: number;

  /**
   * The current side's version, git's `%A`, which the merge is written over.
   *
   * @example ".merge_file_d4e5f6"
   */
  oursPath: string;

  /**
   * The path the merge is for, git's `%P`, for messages only.
   *
   * @example "docs/decisions/actor.md"
   */
  recordPath: string;

  /**
   * The other side's version, git's `%B`.
   *
   * @example ".merge_file_g7h8i9"
   */
  theirsPath: string;
};

/**
 * How to call `okf merge-driver`, printed for its `--help` and after a usage
 * error.
 */
export const MERGE_DRIVER_USAGE = `usage: okf merge-driver [options] <base> <ours> <theirs> <path>

A git merge driver for records, which git runs, writing the merge over
<ours>.

- It merges as git does first, and keeps a clean merge.
  - A clean merge that differs from both sides beyond the stamps, under a
    sign-off that still reads as current, is re-stamped as below.

- When only a record's sign-off stamps conflict, it merges the rest:
  - the stamps are \`verified\`, \`generated\`, \`x-okf-restamp-reason\`,
    and a \`draft\` or \`stable\` \`status\`;

  - it keeps the current side's stamps and adds each field only the other
    side has;

  - it re-stamps \`generated\` from the clock and sets a \`stable\` record
    back to \`status: draft\`, since neither side signed off the merged
    text.

- Any other conflict, or a file it can't read as a record, keeps git's own
  merge, conflict markers and all.

- It exits 0 for a clean merge, and 1 when it left markers or a merge it
  couldn't re-stamp, which stops git's merge.

- okf init turns it on: it names each bundle's records in .gitattributes,
  and sets merge.okf.name and merge.okf.driver in the clone it runs in.
  - Each other clone runs okf init --git-config-only once, since git never
    reads its config from the repo.

options:
  --marker-size <n>       how long each conflict marker is (default: 7)
  --base-label <label>    the ancestor's label (default: base)
  --ours-label <label>    the current side's label (default: ours)
  --theirs-label <label>  the other side's label (default: theirs)
  --help, -h              print this help`;

/** The conflict marker size git uses when nothing sets one. */
const DEFAULT_MARKER_SIZE = 7;

/**
 * Read `okf merge-driver`'s command line into options, or say why it can't
 * run.
 */
export function parseMergeDriverArgs(
  args: readonly string[]
): ParsedArgs<MergeDriverOptions> {
  let parsed: ReturnType<typeof parseMergeDriverLine>;

  try {
    parsed = parseMergeDriverLine(args);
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

  const [basePath, oursPath, theirsPath, recordPath, extra] = positionals;

  // Four positionals means the first three are there too.
  if (
    recordPath === undefined ||
    extra !== undefined ||
    basePath === undefined ||
    oursPath === undefined ||
    theirsPath === undefined
  ) {
    return {
      kind: "invalid",
      message: "Name the base, ours and theirs files, then the path.",
    };
  }

  const markerText = values["marker-size"] ?? String(DEFAULT_MARKER_SIZE);
  const markerSize = Number(markerText);

  // Only the plain whole number git's `%L` gives, not `0x10` or `1e1`.
  if (!/^\d+$/u.test(markerText) || markerSize < 1) {
    return {
      kind: "invalid",
      message: "--marker-size takes a whole number above 0.",
    };
  }

  return {
    kind: "options",
    options: {
      basePath,
      labels: {
        base: values["base-label"] ?? "base",
        ours: values["ours-label"] ?? "ours",
        theirs: values["theirs-label"] ?? "theirs",
      },
      markerSize,
      oursPath,
      recordPath,
      theirsPath,
    },
  };
}

/**
 * Run `parseArgs` over `okf merge-driver`'s flags.
 *
 * - It throws on an unknown flag or a missing value, which the caller turns
 *   into a usage error.
 */
function parseMergeDriverLine(args: readonly string[]) {
  return parseArgs({
    allowPositionals: true,
    args: [...args],
    options: {
      "base-label": { type: "string" },
      help: { short: "h", type: "boolean" },
      "marker-size": { type: "string" },
      "ours-label": { type: "string" },
      "theirs-label": { type: "string" },
    },
    strict: true,
  });
}
