import type { CommandFlags, ParsedArgs } from "./shared.ts";
import type { StatusFormat } from "./status.ts";

import { findBundlesProblem, readCommandLine } from "./shared.ts";
import { readStatusFormat } from "./status.ts";

/** How `okf check` prints its report: the formats `okf status` takes. */
export type CheckFormat = StatusFormat;

/** The flags an `okf check` run was given. */
export type CheckOptions = {
  /**
   * Bundle directories passed with `--bundle`, relative to where the command
   * was run; empty means "use the config".
   *
   * @example `["docs/decisions"]`
   */
  bundles: readonly string[];

  /**
   * How to print the report, from `--format`.
   *
   * @example "json"
   */
  format: CheckFormat;

  /**
   * Whether `--changed` asked to report only on the files changed since the
   * base branch.
   *
   * @example true
   */
  isChanged: boolean;

  /**
   * Whether `--dry-run` asked to print the fixes as diffs and write nothing,
   * then report what they'd leave.
   *
   * @example true
   */
  isDryRun: boolean;

  /**
   * Whether `--fix` asked to fix what has one obvious fix, then report
   * what's left.
   *
   * @example true
   */
  isFix: boolean;

  /**
   * Whether a warning fails the run too, from `--strict`.
   *
   * @example true
   */
  isStrict: boolean;

  /**
   * Where `--review-file` asked to write each draft's `T001` finding, for
   * `okf review-comments`, from where the command was run; those findings
   * then print as lines but not as annotations.
   *
   * @example "/tmp/okf-drafts.json"
   */
  reviewFile: string | undefined;
};

/** How to call `okf check`, printed for `--help` and after a usage error. */
export const CHECK_USAGE = `usage: okf check [options]

Reports problems in the bundles against the rules OKF's spec states, and
whether each record's sign-off still holds: every Markdown file git would
track, records, index.md and log.md alike. Each finding names its file,
line, severity, and rule. It writes nothing unless --fix. In GitHub
Actions, text findings also print as annotations on the files.

A record whose body changed since the base branch is an error while a
sign-off from before the change still counts, as when generated.at wasn't
re-stamped. A draft is a notice, or as \`okf.drafts\` in package.json says:
allow, warn, or block.

The house rules, such as sorted tags or an index that matches its records,
run only as \`okf.rules\` in package.json turns each on: warn or error.

--fix, or \`okf format\`, first fixes the house-rule findings that have
one obvious fix: unsorted tags, a flow tags list under tags-layout block,
sources out of order by id, keys out of key-order's order, index lines
okf index would rewrite, and an unlinked issue, which it links as [#N]
with a definition at the end of the record.
It moves text as written and never edits generated or verified. A
frontmatter fix keeps a sign-off holding; a linked issue changes the
body, so re-stamp a signed-off record with okf touch and sign it off
again. An index fix writes the whole index as okf index would. Under
--changed it fixes only the files the branch changed, and their
indexes. A file it can't fix safely is named, and keeps its
findings, which decide the exit code. Then it reports what's left. It
commits nothing. With --dry-run it prints each fix as a diff instead,
writes nothing, and reports what the fixes would leave.

It exits 1 on an error-level finding, a file it can't read, or a write
that fails, and under --strict on a warning too; otherwise 0.

options:
  --bundle <dir>     a bundle directory to check; repeat for more
                     (default: \`okf.bundles\` in package.json)
  --changed          report only on files changed since the base branch
  --fix              fix what has one obvious fix, then report the rest
  --dry-run          with --fix: print each fix as a diff, and write
                     nothing
  --format <format>  text (the default) or json
  --review-file <file>
                     write each draft's T001 finding to <file> as JSON,
                     for okf review-comments, and leave it out of the
                     annotations; text format only
  --strict           fail on warnings too
  --help, -h         print this help`;

/** How to call `okf format`, printed for `--help` and after a usage error. */
export const FORMAT_USAGE = `usage: okf format [options]

The same as okf check --fix: fixes what okf check finds that has one
obvious fix, as the house rules \`okf.rules\` turns on in package.json
ask, then reports what's left. It never edits generated or verified, and
commits nothing; run \`okf check --help\` for what it fixes.

A fix it refuses keeps its findings, which decide the exit code: 1 on an
error-level finding, a file it can't read, or a write that fails, and
under --strict on a warning too; otherwise 0.

options:
  --bundle <dir>     a bundle directory to fix; repeat for more
                     (default: \`okf.bundles\` in package.json)
  --changed          fix only the files changed since the base branch,
                     and their indexes, and report on those
  --dry-run          print each fix as a diff, and write nothing
  --format <format>  text (the default) or json
  --review-file <file>
                     write each draft's T001 finding to <file> as JSON,
                     for okf review-comments; text format only
  --strict           fail on warnings too
  --help, -h         print this help`;

/** `okf check`'s and `okf format`'s flags, which `readCommandLine` reads. */
const CHECK_FLAGS = {
  bundle: { multiple: true, type: "string" },
  changed: { type: "boolean" },
  "dry-run": { type: "boolean" },
  fix: { type: "boolean" },
  format: { type: "string" },
  help: { short: "h", type: "boolean" },
  "review-file": { type: "string" },
  strict: { type: "boolean" },
} as const satisfies CommandFlags;

/** Read `okf check`'s command line into options, or say why it can't run. */
export function parseCheckArgs(
  args: readonly string[]
): ParsedArgs<CheckOptions> {
  return parseCheckCommandArgs({ args, command: "okf check" });
}

/**
 * Read `okf format`'s command line, which takes `okf check`'s flags, into
 * options, or say why it can't run, under its own name.
 */
export function parseFormatArgs(
  args: readonly string[]
): ParsedArgs<CheckOptions> {
  return parseCheckCommandArgs({ args, command: "okf format" });
}

/** Read `okf check`'s flags under the name the command was run by. */
function parseCheckCommandArgs(params: {
  /** The arguments after the command's name. @example ["--strict"] */
  args: readonly string[];

  /** The name the command was run by. @example "okf check" */
  command: "okf check" | "okf format";
}): ParsedArgs<CheckOptions> {
  const { args, command } = params;
  const read = readCommandLine({ args, flags: CHECK_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const bundles = values.bundle ?? [];
  const problem = findBundlesProblem({
    bundles,
    command,
    positionals,
  });

  if (problem !== undefined) {
    return { kind: "invalid", message: problem };
  }

  const format = readStatusFormat(values.format);
  const reviewFile = values["review-file"];

  if (!format.isOk) {
    return { kind: "invalid", message: format.reason };
  }

  // A JSON report already holds every finding, drafts included.
  if (reviewFile !== undefined && format.value === "json") {
    return {
      kind: "invalid",
      message: "--review-file takes the text format, not --format json.",
    };
  }

  const isDryRun = values["dry-run"] === true;
  const isFix = values.fix === true;

  // `okf check` alone writes nothing, so a dry run of it would mean nothing.
  if (isDryRun && command === "okf check" && !isFix) {
    return {
      kind: "invalid",
      message:
        "--dry-run goes with --fix; okf check writes nothing without it.",
    };
  }

  if (isDryRun && reviewFile !== undefined) {
    return {
      kind: "invalid",
      message: "--dry-run writes nothing, so it doesn't take --review-file.",
    };
  }

  return {
    kind: "options",
    options: {
      bundles,
      format: format.value,
      isChanged: values.changed === true,
      isDryRun,
      isFix,
      isStrict: values.strict === true,
      reviewFile,
    },
  };
}
