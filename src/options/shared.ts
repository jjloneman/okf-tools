import { parseArgs } from "node:util";

import type { CliOptions } from "./verify.ts";

import { describeError } from "../output.ts";

/**
 * What reading a command line found: help, a usage error, or the line
 * `parseArgs` read, for the command's own checks.
 *
 * - `Line` is what the command's `parseArgs` call returns.
 */
export type CommandLineRead<Line> =
  | {
      /**
       * The line was read, and doesn't ask for help.
       *
       * @example "line"
       */
      kind: "line";

      /**
       * What `parseArgs` read.
       *
       * @example `{ positionals: ["a.md"], values: { by: "human:x" } }`
       */
      line: Line;
    }
  | ParsedArgsRefusal;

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

/** A parser's answer when it runs nothing: help, or a usage error. */
export type ParsedArgsRefusal = Extract<
  ParsedArgs<never>,
  {
    /** Help was asked for, or the line isn't valid. @example "help" */
    kind: "help" | "invalid";
  }
>;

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

  /** The command's name, for the message. @example "okf tags" */
  command: string;

  /** The arguments that aren't flags. @example [] */
  positionals: readonly string[];
}): string | undefined {
  const { bundles, command, positionals } = params;
  const [extra] = positionals;

  return extra === undefined
    ? findBundleFlagProblem(bundles)
    : `${command} takes no paths, but was given ${extra}.`;
}

/**
 * Check that a command that takes record paths was given at least one.
 *
 * @returns the problem, or `undefined` when there is none.
 */
export function findRecordPathsProblem(
  positionals: readonly string[]
): string | undefined {
  return positionals.length === 0 ? "Name at least one record." : undefined;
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
 * Read a command line with the command's strict `parseArgs` call.
 *
 * - `--help` anywhere asks for help, even beside a flag `parseArgs` refuses.
 * - Any other refusal is a usage error, with `parseArgs`' message.
 */
export function readCommandLine<
  Line extends {
    /**
     * The flags' values; `help` is `true` under `--help`.
     *
     * @example `{ help: true }`
     */
    values: {
      /** Whether `--help` or `-h` was passed. @example true */
      help?: boolean | undefined;
    };
  },
>(params: {
  /** The arguments after the command's name. @example ["--strict"] */
  args: readonly string[];

  /**
   * The command's strict `parseArgs` call, which throws on a bad flag.
   *
   * @example
   * ```ts
   * (args: readonly string[]) =>
   *   parseArgs({
   *     allowPositionals: true,
   *     args: [...args],
   *     options: { help: { short: "h", type: "boolean" } },
   *     strict: true,
   *   })
   * ```
   */
  parse: (args: readonly string[]) => Line;
}): CommandLineRead<Line> {
  const { args, parse } = params;
  let line: Line;

  try {
    line = parse(args);
  } catch (error) {
    // Asking for help is never a usage error, even beside a flag that is.
    return isHelpAsked(args)
      ? { kind: "help" }
      : { kind: "invalid", message: describeError(error) };
  }

  return line.values.help === true ? { kind: "help" } : { kind: "line", line };
}

/**
 * Whether the command line asks for help, read loosely so an unknown flag or
 * a missing value beside it can't throw.
 */
function isHelpAsked(args: readonly string[]): boolean {
  const { values } = parseArgs({
    allowPositionals: true,
    args: [...args],
    options: { help: { short: "h", type: "boolean" } },
    strict: false,
  });

  return values.help === true;
}
