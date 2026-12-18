import type { ExitCode } from "../exit-codes.ts";
import type { CommandParams } from "./context.ts";

import { runConfig } from "../config-command.ts";
import { CONFIG_USAGE, parseConfigArgs } from "../options/config.ts";
import { answerRefusal } from "./run-command.ts";

/**
 * Run `okf config`: read its arguments, then list the okf config or edit one
 * of its settings.
 */
export function runConfigCommand(params: CommandParams): ExitCode {
  const { args, cwd, output } = params;
  const parsed = parseConfigArgs(args);

  return parsed.kind === "options"
    ? runConfig({ cwd, options: parsed.options, output })
    : answerRefusal({ output, refusal: parsed, usage: CONFIG_USAGE });
}
