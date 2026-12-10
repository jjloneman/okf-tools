/*
 * The steps every runner in `src/cli/` shares, so a change to how a usage
 * error reads, or to how a failure prints, is made once; `okf guide`,
 * `okf init` and `run`, which have no runner, answer a refusal here too.
 *
 * - It imports only types beside `exit-codes.ts` and `output.ts`, so a
 *   runner that builds no context, such as `okf merge-driver`'s, loads no
 *   config or git code through it.
 */
import type { ExitCode } from "../exit-codes.ts";
import type { ParsedArgs, ParsedArgsRefusal } from "../options/shared.ts";
import type { Outcome } from "../outcome.ts";
import type { Output } from "../output.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { describeError } from "../output.ts";

/**
 * Answer a parser that runs nothing: print the usage for `--help`, or the
 * problem and the usage for a usage error.
 *
 * @returns `0` for help, `1` for a usage error.
 */
export function answerRefusal(params: {
  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;

  /**
   * The parser's answer: help, or why the line can't run.
   *
   * @example `{ kind: "invalid", message: "--yes needs --changed." }`
   */
  refusal: ParsedArgsRefusal;

  /** The command's usage text. @example TAGS_USAGE */
  usage: string;
}): ExitCode {
  const { output, refusal, usage } = params;

  if (refusal.kind === "help") {
    output.info(usage);

    return EXIT_CODES.ok;
  }

  output.error(`${refusal.message}\n\n${usage}`);

  return EXIT_CODES.failure;
}

/**
 * Run a command that builds a context: parse its arguments, answer help or a
 * usage error, build the context, then run it, printing why when the context
 * can't be built or anything throws.
 *
 * @returns `0` for help, `1` for a usage error, a context it can't build or
 *   a throw, or else the command's own exit code.
 */
export async function runParsedCommand<Options, Context>(params: {
  /** The arguments after the command's name. @example ["--strict"] */
  args: readonly string[];

  /**
   * Build the context the command runs with, from its options.
   *
   * @example `(options) => buildBundleContext({ bundles: options.bundles, cwd, output })`
   */
  buildContext: (options: Options) => Outcome<Context>;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;

  /** The command's parser. @example parseTagsArgs */
  parse: (args: readonly string[]) => ParsedArgs<Options>;

  /**
   * Run the command with its context and options.
   *
   * @example `({ context, options }) => runTags({ context, format: options.format })`
   */
  run: (params: {
    /** The context `buildContext` built. @example `{ repoRoot: "/repo", … }` */
    context: Context;

    /** The parsed options. @example `{ bundles: [], format: "text" }` */
    options: Options;
  }) => ExitCode | Promise<ExitCode>;

  /** The command's usage text. @example TAGS_USAGE */
  usage: string;
}): Promise<ExitCode> {
  const { args, buildContext, output, parse, run, usage } = params;
  const parsed = parse(args);

  if (parsed.kind !== "options") {
    return answerRefusal({ output, refusal: parsed, usage });
  }

  const { options } = parsed;

  try {
    const context = buildContext(options);

    if (!context.isOk) {
      output.error(context.reason);

      return EXIT_CODES.failure;
    }

    return await run({ context: context.value, options });
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}
