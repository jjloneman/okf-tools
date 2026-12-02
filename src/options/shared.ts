import type { ParseArgsOptionsConfig } from "node:util";

import { parseArgs } from "node:util";

import type { CliOptions } from "./verify.ts";

import { describeError } from "../output.ts";

/**
 * A command's flags, as `parseArgs` takes them, `--help` and `-h` among them.
 */
export type CommandFlags = {
  /**
   * `--help`, or `-h`, which every command takes.
   *
   * @example `{ short: "h", type: "boolean" }`
   */
  help: {
    /** The short form. @example "h" */
    short: "h";

    /** It holds no value. @example "boolean" */
    type: "boolean";
  };
} & ParseArgsOptionsConfig;

/** What a strict `parseArgs` reads from a line, by the command's flags. */
export type CommandLine<Flags extends CommandFlags> = ReturnType<
  typeof parseArgs<{
    /** Paths are allowed; each command checks its own. @example true */
    allowPositionals: true;

    /** The arguments after the command's name. @example ["--strict"] */
    args: string[];

    /**
     * The command's flags.
     *
     * @example `{ help: { short: "h", type: "boolean" } }`
     */
    options: Flags;

    /** An unknown flag or a missing value throws. @example true */
    strict: true;
  }>
>;

/**
 * What reading a command line found: help, a usage error, or the line
 * `parseArgs` read, for the command's own checks.
 *
 * - `Line` is what `parseArgs` returns for the command's flags.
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

  return (
    findNoPathsProblem({ command, positionals }) ??
    findBundleFlagProblem(bundles)
  );
}

/**
 * Check that a command that takes no paths was given none.
 *
 * @returns the problem, or `undefined` when there is none.
 */
export function findNoPathsProblem(params: {
  /** The command's name, for the message. @example "okf guide" */
  command: string;

  /** The arguments that aren't flags. @example [] */
  positionals: readonly string[];
}): string | undefined {
  const { command, positionals } = params;
  const [extra] = positionals;

  return extra === undefined
    ? undefined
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
 * Check the text flags `okf deprecate`, `okf new` and `okf touch` write into
 * the frontmatter: each must hold something, on one line.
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
 * Read a command line with a strict `parseArgs` over the command's flags.
 *
 * - `--help` anywhere asks for help, even beside a flag `parseArgs` refuses.
 * - A flag's value is never help, so `--reason -h` is a usage error, whose
 *   message says to write `--reason=-h`'s form.
 * - Any other refusal is a usage error, with `parseArgs`' message.
 */
export function readCommandLine<const Flags extends CommandFlags>(params: {
  /** The arguments after the command's name. @example ["--strict"] */
  args: readonly string[];

  /**
   * The command's flags.
   *
   * @example
   * ```ts
   * {
   *   help: { short: "h", type: "boolean" },
   *   strict: { type: "boolean" },
   * }
   * ```
   */
  flags: Flags;
}): CommandLineRead<CommandLine<Flags>> {
  const { args, flags } = params;
  let line: CommandLine<Flags>;

  try {
    line = parseArgs({
      allowPositionals: true,
      args: [...args],
      options: flags,
      strict: true,
    });
  } catch (error) {
    // Asking for help is never a usage error, even beside a flag that is.
    return isHelpAsked({ args, flags })
      ? { kind: "help" }
      : { kind: "invalid", message: describeError(error) };
  }

  // Every command's flags hold --help, but its values' type is generic here.
  const values: {
    /** Whether `--help` or `-h` was passed. @example true */
    help?: boolean | undefined;
  } = line.values;

  return values.help === true ? { kind: "help" } : { kind: "line", line };
}

/**
 * Whether the command line asks for help, read loosely so an unknown flag or
 * a missing value beside it can't throw.
 *
 * - It reads the command's own flags, so a flag's value of `-h` stays its
 *   value.
 */
function isHelpAsked(params: {
  /** The arguments after the command's name. @example ["--bogus", "-h"] */
  args: readonly string[];

  /**
   * The command's flags.
   *
   * @example `{ help: { short: "h", type: "boolean" } }`
   */
  flags: CommandFlags;
}): boolean {
  const { args, flags } = params;
  const { values } = parseArgs({
    allowPositionals: true,
    args: [...args],
    options: flags,
    strict: false,
  });

  return values.help === true;
}
