import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { OkfConfig } from "../config.ts";
import type { CliOptions } from "../options/verify.ts";
import type { Outcome } from "../outcome.ts";
import type { Output } from "../output.ts";
import type { BundleContext, RunContext } from "../run-context.ts";

import {
  describeNoBundles,
  readOkfConfig,
  resolveSettings,
  selectBundleDirs,
} from "../config.ts";
import { findRepoRoot } from "../git.ts";
import { resolveBundleDirs } from "../repo-paths.ts";
import { spellLikeRepoRoot } from "../working-directory.ts";

/**
 * What a command that reads only its arguments and the directory is run with.
 */
export type CommandParams = {
  /** The arguments after the command's name. @example ["--strict"] */
  args: readonly string[];

  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;
};

/**
 * Resolve the repo and bundles a command works with when it needs no one's
 * sign-off: `okf check`, `okf deprecate`, `okf index`, `okf migrate`,
 * `okf new`, `okf tags`, and `okf touch`.
 */
export function buildBundleContext(params: {
  /** The bundle directories asked for, over the config's. @example [] */
  bundles: readonly string[];

  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;
}): Outcome<BundleContext & Pick<OkfConfig, "drafts" | "rules">> {
  const { bundles, output } = params;
  const repo = readRepo(params.cwd);

  if (!repo.isOk) {
    return repo;
  }

  const { config, cwd, repoRoot } = repo.value;
  const bundleDirs = selectBundleDirs({
    config,
    cwd,
    options: { bundles },
    repoRoot,
  });

  if (bundleDirs.length === 0) {
    return {
      isOk: false,
      reason: describeNoBundles(path.join(repoRoot, "package.json")),
    };
  }

  const resolved = resolveBundleDirs({ bundleDirs, repoRoot });

  if (!resolved.isOk) {
    return resolved;
  }

  return {
    isOk: true,
    value: {
      bundleDirs: resolved.value,
      cwd,
      drafts: config.drafts,
      excludeGlobs: config.exclude ?? [],
      output,
      repoRoot,
      rules: config.rules,
    },
  };
}

/** Resolve the repo, config, bundles, and actor a run works with. */
export function buildContext(params: {
  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /**
   * The flags that decide the bundles and the actor.
   *
   * @example `{ bundles: [] }`
   */
  options: Pick<CliOptions, "bundles" | "by" | "shouldCommit" | "staleIn">;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;
}): Outcome<RunContext> {
  const { options, output } = params;
  const repo = readRepo(params.cwd);

  if (!repo.isOk) {
    return repo;
  }

  const { config, cwd, repoRoot } = repo.value;

  const settings = resolveSettings({
    config,
    cwd,
    options,
    repoRoot,
  });

  if (!settings.isOk) {
    return settings;
  }

  const { bundleDirs, excludeGlobs, style, verifiedBy } = settings.settings;
  const bundles = resolveBundleDirs({ bundleDirs, repoRoot });

  if (!bundles.isOk) {
    return bundles;
  }

  return {
    isOk: true,
    value: {
      bundleDirs: bundles.value,
      cwd,
      excludeGlobs,
      output,
      repoRoot,
      shouldCommit: options.shouldCommit,
      staleIn: options.staleIn,
      style,
      verifiedBy,
    },
  };
}

/**
 * Find the repo the command was run in, spell the directory as its root
 * does, and read the `okf` block of its `package.json`.
 */
function readRepo(runFrom: string): Outcome<{
  /**
   * The `okf` block of the repo's `package.json`.
   *
   * @example `{ bundles: ["docs/decisions"], … }`
   */
  config: OkfConfig;

  /** The directory, spelled as the repo's root is. @example "/repo/docs" */
  cwd: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}> {
  const root = findRepoRoot(runFrom);

  if (!root.isOk) {
    return root;
  }

  const repoRoot = root.value;
  const cwd = spellLikeRepoRoot({ cwd: runFrom, repoRoot });
  const packageJsonPath = path.join(repoRoot, "package.json");

  const config = readOkfConfig(
    existsSync(packageJsonPath)
      ? readFileSync(packageJsonPath, "utf8")
      : undefined
  );

  if (!config.isOk) {
    return config;
  }

  return { isOk: true, value: { config: config.config, cwd, repoRoot } };
}
