import type { ExitCode } from "../exit-codes.ts";
import type { Output } from "../output.ts";

import { EXIT_CODES } from "../exit-codes.ts";
import { runHook } from "../hook.ts";
import { HOOK_USAGE, parseHookArgs } from "../options/hook.ts";
import { describeError, toTerminalLine } from "../output.ts";

/** The process's stdin as a stream of bytes, or a test's stand-in for it. */
export type HookInput = {
  /**
   * Whether it's a terminal, as when someone runs `okf hook` by hand.
   *
   * @example true
   */
  readonly isTTY?: boolean | undefined;
} & AsyncIterable<Uint8Array>;

/** Why `okf hook` won't read a terminal, which would wait for input. */
const TERMINAL_REFUSAL =
  "okf hook reads the JSON Claude Code sends a hook on stdin, so it doesn't run in a terminal; okf init --claude-hook adds it to .claude/settings.json.";

/**
 * Run `okf hook`: read its arguments, then the JSON Claude Code sends on
 * stdin, then check the file the tool wrote.
 *
 * - It needs no repo from where it's run: it finds the repo from the file.
 *
 * - It refuses a terminal, where it would wait for input nobody sends.
 */
export async function runHookCommand(params: {
  /** The arguments after `hook`. @example [] */
  args: readonly string[];

  /**
   * Claude Code's JSON, as the process's stdin; empty when left out.
   *
   * @example `process.stdin`
   */
  input: HookInput | undefined;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;
}): Promise<ExitCode> {
  const { args, input, output } = params;
  const parsed = parseHookArgs(args);

  if (parsed.kind === "help") {
    output.info(HOOK_USAGE);

    return EXIT_CODES.ok;
  }

  if (parsed.kind === "invalid") {
    output.error(`${parsed.message}\n\n${HOOK_USAGE}`);

    return EXIT_CODES.failure;
  }

  if (input?.isTTY === true) {
    output.error(`${TERMINAL_REFUSAL}\n\n${HOOK_USAGE}`);

    return EXIT_CODES.failure;
  }

  try {
    const answer = runHook({
      input: await readInput(input),
      output,
      projectDir: process.env.CLAUDE_PROJECT_DIR,
    });

    if (!answer.isOk) {
      output.error(toTerminalLine(answer.reason));

      return EXIT_CODES.failure;
    }

    if (answer.value !== undefined) {
      output.data(answer.value);
    }

    return EXIT_CODES.ok;
  } catch (error) {
    output.error(describeError(error));

    return EXIT_CODES.failure;
  }
}

/** Read a stream to its end as UTF-8 text; none reads as empty. */
async function readInput(input: HookInput | undefined): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";

  for await (const chunk of input ?? []) {
    text += decoder.decode(chunk, { stream: true });
  }

  return text + decoder.decode();
}
