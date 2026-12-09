/*
 * The setup the tests of `run` and each command it dispatches to share,
 * imported as `#test/cli`.
 *
 * - Each test gets a scratch repo, with both bundles and one signer unless
 *   the file gives its own `package.json`, and the lines a run prints are kept
 *   in arrays emptied before each test, so a test file reads them from one
 *   `useCli()` at its top, and runs `okf` with its `runOkf`.
 *
 * - A file whose tests need no repo, such as `okf guide`'s, keeps the lines
 *   with `useConsole()` alone.
 *
 * - The verify command's tests run under both of its names, from
 *   `INVOCATIONS`, through the runners `forInvocation` gives each.
 */
import path from "node:path";
import { afterEach, beforeEach, vi } from "vitest";

import type { RunParams } from "../src/cli.ts";
import type { TestRepo } from "./repo.ts";

import { run } from "../src/cli.ts";
import { draftRecord, useTestRepo, verifiedRecord } from "./repo.ts";

/** Each test repo's `package.json`: both bundles, and one human signer. */
const CONFIG = JSON.stringify({
  okf: {
    bundles: ["docs/decisions", "docs/references"],
    verifiedBy: "human:jjloneman",
  },
});

/**
 * The two names the verify command runs under, each test running under both.
 *
 * - `okf verify` takes the command as `okf`'s first argument, and prints
 *   under `[okf]`.
 *
 * - `okf-verify` is its alias, and prints under its own name.
 */
export const INVOCATIONS = [
  {
    command: "okf verify",
    prefix: "[okf]",
    program: "okf",
    toArgs: (args: readonly string[]): string[] => ["verify", ...args],
  },
  {
    command: "okf-verify",
    prefix: "[okf-verify]",
    program: "okf-verify",
    toArgs: (args: readonly string[]): string[] => [...args],
  },
] as const;

/** A name the verify command runs under, one of `INVOCATIONS`. */
type Invocation = (typeof INVOCATIONS)[number];

/** What `runOkf` takes: `run`'s parameters, with `cwd` left optional. */
type OkfRunParams = {
  /**
   * The directory to run from, the repo root when left out.
   *
   * @example "/repo/docs"
   */
  cwd?: string;
} & Omit<RunParams, "cwd" | "isInteractive" | "program">;

/**
 * Commit the records the `run --yes` tests start from, a draft and a
 * signed-off record in `docs/decisions` and two drafts in `docs/references`,
 * then check out a `feature` branch for them to change.
 *
 * @param repo - The current test's scratch repo.
 */
export function commitYesRecords(repo: TestRepo): void {
  repo.write("docs/decisions/a.md", draftRecord("A"));
  repo.write(
    "docs/decisions/b.md",
    verifiedRecord({ by: "human:jjloneman", title: "B" })
  );
  repo.write("docs/references/c.md", draftRecord("C"));
  repo.write("docs/references/d.md", draftRecord("D"));
  repo.commitAll("add records");
  repo.git("checkout", "--quiet", "-b", "feature");
}

/** Give runners that run the verify command under one of its names. */
export function forInvocation(params: {
  /** The name to run it under. @example `INVOCATIONS[0]` */
  invocation: Invocation;

  /** The current test's scratch repo. @example `useCli().repo` */
  repo: TestRepo;
}): {
  /**
   * A pattern for a line that starts with the invocation's prefix.
   *
   * @example `prefixed(/verified a\.md$/u)`
   */
  prefixed: (pattern: RegExp) => RegExp;

  /**
   * Run the verify command under the invocation's name; with
   * `isInteractive: true` and no `--yes`, it starts the real prompts unless
   * the test file mocks `src/interactive.ts`, as `verify.test.ts` does.
   *
   * @example `runCli({ args: [], cwd: repo.root, isInteractive: true })`
   */
  runCli: (params: Omit<RunParams, "program">) => Promise<number>;

  /**
   * Run it non-interactively from the repo root, or a directory in it.
   *
   * @example `runIn(["--yes", "--changed"])`
   */
  runIn: (args: string[], directory?: string) => Promise<number>;
} {
  const { invocation, repo } = params;

  const prefixed = (pattern: RegExp): RegExp => {
    const prefix = invocation.prefix.replaceAll(/[[\]]/gu, String.raw`\$&`);

    return new RegExp(`^${prefix} ${pattern.source}`, pattern.flags);
  };

  const runCli = (cliParams: Omit<RunParams, "program">): Promise<number> =>
    run({
      ...cliParams,
      args: invocation.toArgs(cliParams.args),
      program: invocation.program,
    });

  const runIn = (args: string[], directory = "."): Promise<number> =>
    runCli({
      args,
      cwd: path.join(repo.root, directory),
      isInteractive: false,
    });

  return { prefixed, runCli, runIn };
}

/**
 * Give each test in the calling file a fresh scratch repo, keeping the lines
 * each run prints, and a runner that runs `okf` in it.
 *
 * @param packageJson - The repo's `package.json`, both bundles and one
 *   signer when left out.
 */
export function useCli(packageJson: string = CONFIG): {
  /** The lines the run wrote to `console.error`. @example [] */
  errors: string[];

  /** The lines the run wrote to `console.log`. @example [] */
  infos: string[];

  /** The current test's scratch repo. @example `createTestRepo()` */
  repo: TestRepo;

  /**
   * Run `okf` non-interactively, from the repo root unless `cwd` names
   * another directory, with `input` as its stdin for `okf hook`.
   *
   * @example `runOkf({ args: ["status", "--format", "json"] })`
   */
  runOkf: (params: OkfRunParams) => Promise<number>;
} {
  const { repo } = useTestRepo(packageJson);
  const { errors, infos } = useConsole();

  const runOkf = (params: OkfRunParams): Promise<number> =>
    run({
      ...params,
      cwd: params.cwd ?? repo.root,
      isInteractive: false,
      program: "okf",
    });

  return { errors, infos, repo, runOkf };
}

/**
 * Keep the lines each test in the calling file prints, in arrays emptied
 * before each test.
 */
export function useConsole(): {
  /** The lines the run wrote to `console.error`. @example [] */
  errors: string[];

  /** The lines the run wrote to `console.log`. @example [] */
  infos: string[];
} {
  const errors: string[] = [];
  const infos: string[] = [];

  beforeEach(() => {
    errors.length = 0;
    infos.length = 0;
    vi.spyOn(console, "error").mockImplementation((line: string) =>
      errors.push(line)
    );
    vi.spyOn(console, "log").mockImplementation((line: string) =>
      infos.push(line)
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  return { errors, infos };
}
