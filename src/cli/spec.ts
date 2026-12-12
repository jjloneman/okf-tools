import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { Output } from "../output.ts";

import { EXIT_CODES, type ExitCode } from "../exit-codes.ts";
import { parseSpecArgs, SPEC_USAGE } from "../options/spec.ts";
import { findSpecSection, readSpecText, SPEC_URL } from "../spec.ts";
import { answerRefusal } from "./run-command.ts";

/**
 * Run `okf spec`: print the OKF spec okf-tools follows, one section of it,
 * or where its file is.
 *
 * - The spec prints as it is, with no `[okf]` prefix and no line break added
 *   after the file's own, so `okf spec > SPEC.md` writes the same bytes; its
 *   usage and errors are prefixed.
 *
 * @returns the exit code.
 */
export function runSpecCommand(params: {
  /** The arguments after `spec`. @example ["--section", "7"] */
  args: readonly string[];

  /** Where the spec and any error print. @example `createOutput("okf")` */
  output: Output;

  /**
   * The spec's file, the installed package's copy when left out.
   *
   * @example `new URL("file:///pkg/spec/SPEC.md")`
   */
  specUrl?: undefined | URL;
}): ExitCode {
  const { args, output, specUrl = SPEC_URL } = params;
  const parsed = parseSpecArgs(args);

  if (parsed.kind === "help" || parsed.kind === "invalid") {
    return answerRefusal({ output, refusal: parsed, usage: SPEC_USAGE });
  }

  if (parsed.kind === "path") {
    const specPath = fileURLToPath(specUrl);

    if (!existsSync(specUrl)) {
      output.error(`The spec isn't at ${specPath}; reinstall okf-tools.`);

      return EXIT_CODES.failure;
    }

    output.data(specPath);

    return EXIT_CODES.ok;
  }

  const spec = readSpecText(specUrl);

  if (!spec.isOk) {
    output.error(spec.reason);

    return EXIT_CODES.failure;
  }

  if (parsed.section === undefined) {
    output.data(spec.text.replace(/\n$/u, ""));

    return EXIT_CODES.ok;
  }

  const section = findSpecSection({ id: parsed.section, text: spec.text });

  if (!section.isOk) {
    output.error(section.reason);

    return EXIT_CODES.failure;
  }

  output.data(section.text);

  return EXIT_CODES.ok;
}
