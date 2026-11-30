import { parseArgs } from "node:util";

import type { CliOptions } from "./verify.ts";

/**
 * What a command's line asked for: help, a run, or nothing valid.
 *
 * - `Options` is the command's own options, the verify command's by default.
 */
export type ParsedArgs<Options = CliOptions> =
  | {
      /**
       * `--help` was passed.
       *
       * @example "help"
       */
      kind: "help";
    }
  | {
      /**
       * The arguments can't be run.
       *
       * @example "invalid"
       */
      kind: "invalid";

      /**
       * Why, without the usage text.
       *
       * @example "--yes needs --changed or at least one record path."
       */
      message: string;
    }
  | {
      /**
       * The arguments describe a run.
       *
       * @example "options"
       */
      kind: "options";

      /**
       * The run's options.
       *
       * @example `{ bundles: [], by: undefined, isChanged: true, isYes: true, recordPaths: [], shouldCommit: true }`
       */
      options: Options;
    };

/**
 * Check the `--bundle` values.
 *
 * @returns the problem, or `undefined` when there is none.
 */
export function findBundleFlagProblem(
  bundles: readonly string[]
): string | undefined {
  return bundles.includes("")
    ? "--bundle needs a directory, not an empty string."
    : undefined;
}

/**
 * Check the arguments of a command that takes bundles but no paths.
 *
 * @returns the problem, or `undefined` when there is none.
 */
export function findBundlesProblem(params: {
  /** The `--bundle` values given. @example ["docs/decisions"] */
  bundles: readonly string[];

  /** The command's name, for the message. @example "okf guide" */
  command: string;

  /** The arguments that aren't flags. @example [] */
  positionals: readonly string[];
}): string | undefined {
  const { bundles, command, positionals } = params;
  const [extra] = positionals;

  if (extra !== undefined) {
    return `${command} takes no paths, but was given ${extra}.`;
  }

  return bundles.includes("")
    ? "--bundle needs a directory, not an empty string."
    : undefined;
}

/**
 * Check the text flags `okf new` and `okf touch` write into the frontmatter:
 * each must hold something, on one line.
 *
 * @returns the problem with the first flag that has one, or `undefined`.
 */
export function findTextProblem(
  values: Readonly<Record<string, readonly string[]>>
): string | undefined {
  for (const [flag, texts] of Object.entries(values)) {
    for (const text of texts) {
      if (text.trim() === "") {
        return `${flag} needs a value, not an empty string.`;
      }

      if (/[\n\r]/u.test(text)) {
        return `${flag} must be one line.`;
      }
    }
  }

  return undefined;
}

/**
 * Whether the command line asks for help, read loosely so an unknown flag or
 * a missing value beside it can't throw.
 */
export function isHelpAsked(args: readonly string[]): boolean {
  const { values } = parseArgs({
    allowPositionals: true,
    args: [...args],
    options: { help: { short: "h", type: "boolean" } },
    strict: false,
  });

  return values.help === true;
}
