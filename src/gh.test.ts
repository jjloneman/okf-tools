import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import { useTestRepo } from "#test/repo";

import {
  createGhRunner,
  describeGhFailure,
  GH_MISSING,
  readGhEnv,
} from "./gh.ts";

/** The current test's scratch repo, which holds the stub `gh`. */
const { repo } = useTestRepo();

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The permissions a stub `gh` needs to run: `rwxr-xr-x`, in octal. */
const EXECUTABLE = 0o755;

/** A time limit for `gh`, in milliseconds, that no real call meets. */
const SHORT_TIMEOUT = 100;

/** More bytes than a pipe holds, 64 KiB on macOS and Linux, four times over. */
const PIPE_OVERFLOW = 4 * 65_536;

/** Put a stub `gh` running the shell script given first on `PATH`. */
function stubGh(script: string): void {
  const bin = path.join(repo.root, ".bin");

  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "gh"), `#!/bin/sh\n${script}\n`);
  chmodSync(path.join(bin, "gh"), EXECUTABLE);
  vi.stubEnv("PATH", `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`);
}

describe("createGhRunner", () => {
  test("runs gh in the folder, with its arguments, stdin and settings", async () => {
    // Given - a gh that prints what it was run with
    stubGh(
      'printf "%s|%s|%s|%s|%s|" "$PWD" "$*" "$GH_PROMPT_DISABLED" "$NO_COLOR" "${GH_FORCE_TTY-unset}"; cat'
    );

    vi.stubEnv("GH_FORCE_TTY", "1");

    // When - it runs with input
    const ran = await createGhRunner(repo.root)({
      args: ["api", "user"],
      input: "{}",
    });

    // Then - it printed the folder, the arguments, the settings and stdin
    expect(ran).toStrictEqual({
      isOk: true,
      value: `${repo.root}|api user|1|1|unset|{}`,
    });
  });

  test("closes stdin with nothing when no input is given", async () => {
    // Given - a gh that echoes its stdin
    stubGh("cat");

    // When - it runs with no input
    const ran = await createGhRunner(repo.root)({ args: [] });

    // Then - it read nothing, and didn't wait
    expect(ran).toStrictEqual({ isOk: true, value: "" });
  });

  test("stops a gh that runs past its time limit, and fails", async () => {
    // Given - a gh that never finishes
    stubGh("exec sleep 30");

    // When - it runs with a short time limit
    const ran = await createGhRunner(repo.root)({
      args: ["api", "user"],
      timeout: SHORT_TIMEOUT,
    });

    // Then - it failed, well before the gh would have finished
    expect(ran.isOk).toBe(false);
  });

  test("passes on gh's own message when it fails", async () => {
    // Given - a gh that fails with a message
    stubGh("echo 'HTTP 404: Not Found' >&2; exit 1");

    // When - it runs
    const ran = await createGhRunner(repo.root)({ args: ["api", "x"] });

    // Then - the message is the reason
    expect(ran).toStrictEqual({ isOk: false, reason: "HTTP 404: Not Found" });
  });

  test("fails without crashing when gh exits before reading its input", async () => {
    // Given - a gh that exits at once, and more input than a pipe holds
    stubGh("echo 'HTTP 401: Bad credentials' >&2; exit 1");

    // When - it runs with that input
    const ran = await createGhRunner(repo.root)({
      args: ["api"],
      input: "x".repeat(PIPE_OVERFLOW),
    });

    // Then - gh's own message is the reason
    expect(ran).toStrictEqual({
      isOk: false,
      reason: "HTTP 401: Bad credentials",
    });
  });

  test("says gh isn't installed when it can't be found", async () => {
    // Given - no gh on PATH
    vi.stubEnv("PATH", path.join(repo.root, "nowhere"));

    // When - it runs
    const ran = await createGhRunner(repo.root)({ args: ["--version"] });

    // Then - it says to install it
    expect(ran).toStrictEqual({ isOk: false, reason: GH_MISSING });
  });
});

describe("describeGhFailure", () => {
  test("words the error when gh printed nothing", () => {
    // Given - a failure with no stderr

    // When - it's described
    const reason = describeGhFailure({
      error: new Error("Command failed: gh"),
      stderr: " \n",
    });

    // Then - the error's message stands in
    expect(reason).toBe("Command failed: gh");
  });
});

describe("readGhEnv", () => {
  test("drops what forces a terminal or color, and turns prompts and color off", () => {
    // Given - an environment forcing a terminal and color
    const env = { CLICOLOR_FORCE: "1", GH_FORCE_TTY: "1", HOME: "/home/jj" };

    // When - gh's environment is read
    const ghEnv = readGhEnv(env);

    // Then - the rest is kept
    expect(ghEnv).toStrictEqual({
      GH_PROMPT_DISABLED: "1",
      HOME: "/home/jj",
      NO_COLOR: "1",
    });
  });
});
