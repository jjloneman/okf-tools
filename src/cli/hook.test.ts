import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, test, vi } from "vitest";

import { useCli } from "#test/cli";
import { record } from "#test/repo";

import type { HookInput } from "./hook.ts";

import { run } from "../cli.ts";
import { EXIT_CODES } from "../exit-codes.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

/** Run `okf hook` from the repo root, with stdin given as a stream. */
function runHook(params: {
  /** The arguments after `hook`. @example [] */
  args?: readonly string[];

  /** The stream on stdin, or none. @example `Readable.from(["{}"])` */
  input: HookInput | undefined;
}): Promise<number> {
  const { args = [], input } = params;

  return run({
    args: ["hook", ...args],
    cwd: repo.root,
    input,
    isInteractive: false,
    program: "okf",
  });
}

describe("run as okf hook", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runHook({ args: ["--help"], input: undefined });

    // Then - the usage, and exit 0
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain("usage: okf hook");
  });

  test("prints why and its usage for a usage error", async () => {
    // When - passing a path
    const code = await runHook({ args: ["a.md"], input: undefined });

    // Then - why, the usage, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain(
      "okf hook takes no paths, but was given a.md."
    );
    expect(errors.join("\n")).toContain("usage: okf hook");
  });

  test("reads Claude Code's JSON from stdin, in any chunks", async () => {
    // Given - a record with no type, and the JSON for its write, split
    // inside a character
    const filePath = path.join(repo.root, "docs/decisions/é.md");

    repo.write("docs/decisions/é.md", record(["title: A"]));
    repo.write("docs/references/index.md", "# References\n");
    vi.stubEnv("CLAUDE_PROJECT_DIR", repo.root);

    const json = Buffer.from(
      JSON.stringify({ tool_input: { file_path: filePath } })
    );
    const split = json.indexOf(Buffer.from("é")) + 1;

    // When - the hook runs on it
    const code = await runHook({
      input: Readable.from([json.subarray(0, split), json.subarray(split)]),
    });

    // Then - the finding, on stdout, and exit 0
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toHaveLength(1);
    expect(infos[0]).toContain("docs/decisions/é.md:1: warning W120");
  });

  test("prints nothing for a tool that named no file", async () => {
    // When - the hook runs on JSON with no file_path
    const code = await runHook({
      input: Readable.from([Buffer.from('{"tool_name":"Bash"}')]),
    });

    // Then - nothing, and exit 0
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toStrictEqual([]);
  });

  test("refuses a terminal, where it would wait for input", async () => {
    // Given - stdin that's a terminal, as when run by hand
    const input = Object.assign(Readable.from([]), { isTTY: true });

    // When - the hook runs
    const code = await runHook({ input });

    // Then - why, the usage, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("so it doesn't run in a terminal");
    expect(errors.join("\n")).toContain("usage: okf hook");
  });

  test("fails, without blocking, with no stdin", async () => {
    // When - the hook runs with nothing to read
    const code = await runHook({ input: undefined });

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("couldn't parse it");
  });

  test("reports a stream that fails instead of throwing", async () => {
    // Given - stdin that fails as it's read
    const input = Readable.from(
      (function* failing(): Generator<Buffer> {
        yield Buffer.from("{");
        throw new Error("stdin closed");
      })()
    );

    // When - the hook runs on it
    const code = await runHook({ input });

    // Then - the error, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("stdin closed");
  });
});
