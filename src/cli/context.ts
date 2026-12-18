import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { CliOptions } from "../options/verify.ts";
import type { Outcome } from "../outcome.ts";
import type { Output } from "../output.ts";
import type { BundleContext, RunContext } from "../run-context.ts";

import {
  describeNoBundles,
  type OkfConfig,
  readOkfConfig,
  resolveSettings,
  selectBundleDirs,
} from "../config.ts";
import { findRepoRoot } from "../git.ts";
import { resolveBundleDirs } from "../repo-paths.ts";
import { listSigningActors } from "../signing-actors.ts";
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

/** A repo found from a folder, with the `okf` block of its `package.json`. */
export type RepoConfig = {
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
};

/**
 * Resolve the repo and bundles a command works with when it needs no one's
 * sign-off: `okf check`, `okf dashboard`, `okf deprecate`, `okf index`,
 * `okf migrate`, `okf new`, `okf tags`, and `okf touch`.
 */
export function buildBundleContext(params: {
  /**
   * The bundle directories asked for, over the config's, or `undefined` for a
   * command with no `--bundle`.
   *
   * @example []
   */
  bundles: readonly string[] | undefined;

  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;
}): Outcome<
  BundleContext & Pick<OkfConfig, "displayNames" | "drafts" | "rules">
> {
  const { bundles, output } = params;
  const repo = readRepo(params.cwd);

  return repo.isOk
    ? resolveBundleContext({ bundles, output, repo: repo.value })
    : repo;
}

/**
 * Resolve the repo, config, bundles, and actor a run works with.
 *
 * - A read-only command, such as `okf diff` or `okf status`, leaves out
 *   `shouldCommit` and `staleIn`, which only a sign-off reads: they default
 *   to `false` and `undefined`.
 */
export function buildContext(params: {
  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /**
   * The flags that decide the bundles and the actor, and, for a sign-off,
   * whether to commit and when the records go stale.
   *
   * @example `{ bundles: [] }`
   */
  options: Partial<Pick<CliOptions, "shouldCommit" | "staleIn">> &
    Pick<CliOptions, "bundles" | "by">;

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

  const { bundleDirs, displayName, excludeGlobs, style, verifiedBy } =
    settings.settings;
  const bundles = resolveBundleDirs({ bundleDirs, repoRoot });

  if (!bundles.isOk) {
    return bundles;
  }

  return {
    isOk: true,
    value: {
      bundleDirs: bundles.value,
      cwd,
      displayName,
      excludeGlobs,
      output,
      repoRoot,
      shouldCommit: options.shouldCommit ?? false,
      staleIn: options.staleIn,
      style,
      verifiedBy,
    },
  };
}

/**
 * Spell a folder in a repo already found as its root does, and read the
 * `okf` block of the repo's `package.json`.
 */
export function readRepoConfig(params: {
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The folder in the repo the run starts from. @example "/repo/docs" */
  runFrom: string;
}): Outcome<RepoConfig> {
  const { repoRoot, runFrom } = params;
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

/**
 * Read every actor whose sign-off counts, for `okf check` and `okf hook` to
 * judge records by under `unsigned-not-draft`.
 *
 * - With the rule off they aren't read, so a config that names someone who
 *   isn't an actor stops only a run that needs the signers.
 *
 * @returns the actors, none with the rule off, or why one isn't an actor.
 */
export function readRuleSigners(params: {
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The house rules the repo turned on.
   *
   * @example `{ "unsigned-not-draft": "error" }`
   */
  rules: OkfConfig["rules"];
}): Outcome<string[]> {
  const { repoRoot, rules } = params;

  if (rules["unsigned-not-draft"] === undefined) {
    return { isOk: true, value: [] };
  }

  // It's there, since the rule was read from it.
  const packageJsonPath = path.join(repoRoot, "package.json");
  const signers = listSigningActors(readFileSync(packageJsonPath, "utf8"));

  return signers.isOk
    ? signers
    : {
        isOk: false,
        reason: `The house rule unsigned-not-draft can't tell whose sign-off counts, from okf.verifiedBy and okf.signers in ${packageJsonPath}: ${signers.reason}`,
      };
}

/**
 * Resolve the bundles of a repo already read, for `buildBundleContext` and
 * for `okf hook`, which finds its repo from the file it checks.
 *
 * @returns the context, or why the bundles can't be read: none is named, or
 *   one isn't a folder in the repo.
 */
export function resolveBundleContext(params: {
  /**
   * The bundle directories asked for, over the config's, or `undefined` for a
   * command with no `--bundle`.
   *
   * @example []
   */
  bundles: readonly string[] | undefined;

  /** Where the command prints. @example `createOutput("okf")` */
  output: Output;

  /**
   * The repo and its config, from `readRepoConfig`.
   *
   * @example `{ config: { bundles: ["docs"] }, cwd: "/repo", … }`
   */
  repo: RepoConfig;
}): Outcome<
  BundleContext & Pick<OkfConfig, "displayNames" | "drafts" | "rules">
> {
  const { bundles, output, repo } = params;
  const { config, cwd, repoRoot } = repo;
  const bundleDirs = selectBundleDirs({
    config,
    cwd,
    options: { bundles: bundles ?? [] },
    repoRoot,
  });

  if (bundleDirs.length === 0) {
    const packageJsonPath = path.join(repoRoot, "package.json");

    return {
      isOk: false,
      reason:
        bundles === undefined
          ? `No bundles: set \`okf.bundles\` in ${packageJsonPath}.`
          : describeNoBundles(packageJsonPath),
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
      displayNames: config.displayNames,
      drafts: config.drafts,
      excludeGlobs: config.exclude ?? [],
      output,
      repoRoot,
      rules: config.rules,
      style: config.style,
    },
  };
}

/**
 * Find the repo the command was run in, spell the directory as its root
 * does, and read the `okf` block of its `package.json`.
 */
function readRepo(runFrom: string): Outcome<RepoConfig> {
  const root = findRepoRoot(runFrom);

  return root.isOk ? readRepoConfig({ repoRoot: root.value, runFrom }) : root;
}
