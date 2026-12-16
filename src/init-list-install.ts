/*
 * How a repo has okf-tools, for `okf init --list`: the version its
 * `package.json` asks for against the one running, and the commands its
 * package manager adds and runs okf with.
 *
 * - It reads only the repo, never the registry: `npx` already runs the
 *   latest release, which compares itself.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { readPath } from "./json.ts";
import { readPackageVersion } from "./version.ts";

/** How a repo has okf-tools, and how that compares with the one running. */
export type OkfInstall = {
  /**
   * The repo's version against the running one: `absent` when it has none,
   * `source` when the repo is okf-tools itself, and `unknown` when either
   * version can't be read as `<major>.<minor>.<patch>`.
   *
   * @example "older"
   */
  comparison: "absent" | "newer" | "older" | "same" | "source" | "unknown";

  /**
   * The repo's version, or its `package.json`'s own words when no version
   * can be read from them; `undefined` when it has none.
   *
   * @example "0.5.0"
   */
  version: string | undefined;
};

/** The commands a package manager adds okf-tools and runs okf with. */
export type PackageManager = {
  /**
   * The command that adds a dev dependency, before its name.
   *
   * @example "pnpm add -D"
   */
  add: string;

  /**
   * The command that runs the repo's own okf.
   *
   * @example "pnpm exec okf"
   */
  okf: string;
};

/** The package's name, as a repo depends on it. */
export const PACKAGE_NAME = "@jjloneman/okf-tools";

/**
 * Each package manager's commands.
 *
 * - npm's needs the `--`, since `npx --no okf` reads `okf` as `--no`'s value,
 *   and `--no` so it never fetches another package named `okf`.
 */
const MANAGERS = {
  bun: { add: "bun add --dev", okf: "bun run okf" },
  npm: { add: "npm install --save-dev", okf: "npx --no -- okf" },
  pnpm: { add: "pnpm add -D", okf: "pnpm exec okf" },
  yarn: { add: "yarn add --dev", okf: "yarn okf" },
} as const satisfies Readonly<Record<string, PackageManager>>;

/** Each lockfile that names a package manager other than npm. */
const LOCKFILES = [
  { fileName: "pnpm-lock.yaml", manager: MANAGERS.pnpm },
  { fileName: "yarn.lock", manager: MANAGERS.yarn },
  { fileName: "bun.lock", manager: MANAGERS.bun },
  { fileName: "bun.lockb", manager: MANAGERS.bun },
] as const;

/** The `package.json` members that install a package in the repo. */
const DEPENDENCY_KEYS = [
  "devDependencies",
  "dependencies",
  "optionalDependencies",
] as const;

/** A released version, with no prerelease or build part. */
const VERSION = /^(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)$/u;

/** A range whose floor is a version: `^0.5.0`, `~0.5.0` or `>=0.5.0`. */
const RANGE_FLOOR = /^(?:\^|~|>=\s*)(?<floor>\d+\.\d+\.\d+)$/u;

/** The step that adds a version of okf-tools to the repo. */
export function describeInstall(params: {
  /** The repo's package manager. @example readPackageManager(…) */
  manager: PackageManager;

  /** The version to add. @example "0.7.0" */
  version: string;
}): string {
  const { manager, version } = params;

  return `${manager.add} ${PACKAGE_NAME}@${version}`;
}

/**
 * Compare the okf-tools a repo has with the one running.
 *
 * - An exact version in `package.json` counts as it is. Otherwise, as for a
 *   range or pnpm's `catalog:`, the installed copy's does, and a clone with
 *   nothing installed falls back to the range's floor.
 */
export function readInstall(params: {
  /** Whether the running okf is the repo's own source. @example false */
  isSource: boolean;

  /** The repo's `package.json`, parsed. @example `{ name: "app" }` */
  manifest: unknown;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The running version. @example "0.7.0" */
  running: string;
}): OkfInstall {
  const { isSource, manifest, repoRoot, running } = params;

  if (
    isSource ||
    readPath({ keys: ["name"], value: manifest }) === PACKAGE_NAME
  ) {
    return {
      comparison: "source",
      version: readText(readPath({ keys: ["version"], value: manifest })),
    };
  }

  const spec = DEPENDENCY_KEYS.map((key) =>
    readText(readPath({ keys: [key, PACKAGE_NAME], value: manifest }))
  ).find((found) => found !== undefined);

  if (spec === undefined) {
    return { comparison: "absent", version: undefined };
  }

  const version = readSpecVersion({ repoRoot, spec });

  return {
    comparison: compareReleases({ left: version, right: running }),
    version,
  };
}

/**
 * Find the repo's package manager: `packageManager` in `package.json`, or
 * else its lockfile, or else npm, which every Node install has.
 */
export function readPackageManager(params: {
  /** The repo's `package.json`, parsed. @example `{ name: "app" }` */
  manifest: unknown;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): PackageManager {
  const { manifest, repoRoot } = params;
  const field = readText(
    readPath({ keys: ["packageManager"], value: manifest })
  );
  const named = Object.entries(MANAGERS).find(
    ([name]) => name === field?.split("@")[0]
  )?.[1];

  return (
    named ??
    LOCKFILES.find(({ fileName }) => existsSync(path.join(repoRoot, fileName)))
      ?.manager ??
    MANAGERS.npm
  );
}

/** Compare two releases by their numbers, the repo's first. */
function compareReleases(params: {
  /** The repo's version. @example "0.5.0" */
  left: string;

  /** The running version. @example "0.7.0" */
  right: string;
}): "newer" | "older" | "same" | "unknown" {
  const left = VERSION.exec(params.left)?.slice(1).map(Number);
  const right = VERSION.exec(params.right)?.slice(1).map(Number);

  if (left === undefined || right === undefined) {
    return "unknown";
  }

  const difference = left
    .map((part, index) => part - Number(right[index]))
    .find((part) => part !== 0);

  if (difference === undefined) {
    return "same";
  }

  return difference < 0 ? "older" : "newer";
}

/** Read the version a `package.json` entry stands for, or the entry itself. */
function readSpecVersion(params: {
  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The entry, as written. @example "^0.5.0" */
  spec: string;
}): string {
  const { repoRoot, spec } = params;

  if (VERSION.test(spec)) {
    return spec;
  }

  const installed = readPackageVersion(
    pathToFileURL(
      path.join(repoRoot, "node_modules", PACKAGE_NAME, "package.json")
    )
  );

  return VERSION.test(installed)
    ? installed
    : (RANGE_FLOOR.exec(spec)?.groups?.floor ?? spec);
}

/** Read a value as text, or `undefined` when it's anything else. */
function readText(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
