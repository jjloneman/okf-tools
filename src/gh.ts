/*
 * Run GitHub's `gh` CLI for `okf leave-draft`, and for the name `okf verify`
 * suggests, signed in as the person, so okf-tools never holds a token of its
 * own.
 *
 * - `gh` runs with its prompts and colors off, and with `GH_FORCE_TTY` and
 *   `CLICOLOR_FORCE` unset, either of which would color and indent its JSON
 *   in a pipe, so its output is one JSON value per line, as okf reads it.
 */

import { execFile } from "node:child_process";

import type { Outcome } from "./outcome.ts";

import { describeError } from "./output.ts";

/** Run `gh` with the arguments given, writing `input` to its stdin. */
export type GhRun = (params: {
  /** The arguments after `gh`. @example ["api", "user", "--jq", ".login"] */
  args: readonly string[];

  /**
   * What to write to its stdin, closed with nothing when absent.
   *
   * @example `'{"body":"/okf leave-draft all"}'`
   */
  input?: string | undefined;

  /**
   * How long `gh` may run, in milliseconds, before it's stopped and the call
   * fails; it may run as long as it needs when absent.
   *
   * @example 2000
   */
  timeout?: number | undefined;
}) => Promise<Outcome<string>>;

/** Why `gh` can't run when it isn't installed, as a sentence. */
export const GH_MISSING =
  "GitHub's gh CLI isn't installed; install it from https://cli.github.com, sign in with `gh auth login`, then try again.";

/** The error code Node gives a command it can't find. */
const NOT_FOUND = "ENOENT";

/** Make a `gh` runner that runs in a folder, such as the repo's root. */
export function createGhRunner(cwd: string): GhRun {
  return ({ args, input, timeout }) =>
    new Promise((resolve) => {
      const child = execFile(
        "gh",
        [...args],
        {
          cwd,
          encoding: "utf8",
          env: readGhEnv(process.env),

          // Unbounded, since one sign-off comment alone may be 65,536
          // characters.
          maxBuffer: Infinity,

          // Node's `0` means no limit.
          timeout: timeout ?? 0,
        },
        (error, stdout, stderr) => {
          resolve(
            error === null
              ? { isOk: true, value: stdout }
              : { isOk: false, reason: describeGhFailure({ error, stderr }) }
          );
        }
      );

      // A gh that exits before reading its input fails the write with EPIPE,
      // which would otherwise crash okf; its exit already says why.
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input ?? "");
    });
}

/** Say why a `gh` call failed: its own message, or that it isn't installed. */
export function describeGhFailure(params: {
  /** The error `execFile` gave. @example `new Error("Command failed")` */
  error: unknown;

  /** What `gh` printed to stderr. @example "HTTP 404: Not Found" */
  stderr: string;
}): string {
  const { error, stderr } = params;

  if (error instanceof Error && "code" in error && error.code === NOT_FOUND) {
    return GH_MISSING;
  }

  const message = stderr.trim();

  return message === "" ? describeError(error) : message;
}

/**
 * The environment `gh` runs with: the process's, with prompts and color off.
 */
export function readGhEnv(
  env: Readonly<Record<string, string | undefined>>
): Record<string, string | undefined> {
  const { CLICOLOR_FORCE: _forceColor, GH_FORCE_TTY: _forceTty, ...rest } = env;

  return { ...rest, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" };
}
