/*
 * What `okf init --list` reads of a repo once, for every part's row: its
 * `package.json` and `okf` config, its bundles, its okf-tools, its workflows,
 * and the parts it skips.
 *
 * - It writes nothing, and never fails: what can't be read is a problem the
 *   report names, since the report exits 0 whatever it finds.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import type { InitPartName } from "./init-parts.ts";
import type { OkfSetting } from "./okf-settings.ts";
import type { Outcome } from "./outcome.ts";
import type { ReleaseStamp } from "./release-stamp.ts";

import { readConfigFiles, readConfigFilesToWrite } from "./config-files.ts";
import {
  type OkfConfig,
  readOkfConfig,
  readSkippedParts,
  selectBundleDirs,
} from "./config.ts";
import { readWorkingPaths } from "./git-paths.ts";
import { expandPreset } from "./house-rules-preset.ts";
import { INDEX_FILE } from "./index-links.ts";
import { readSchemaState, type SchemaState } from "./init-config.ts";
import { type CiFacts, readCi } from "./init-list-ci.ts";
import {
  type OkfInstall,
  type PackageManager,
  readInstall,
  readPackageManager,
} from "./init-list-install.ts";
import {
  type CallerTargets,
  readCallerTargets,
  type WorkflowsAsk,
} from "./init-workflows.ts";
import { isPlainObject } from "./json.ts";
import { findSourceEntry, quoteForShell } from "./merge-config.ts";
import { readDeclaredVersion } from "./migrate-index.ts";
import {
  chooseConfigFile,
  CONFIG_FILE,
  type ConfigFiles,
  type ConfigSource,
  PACKAGE_JSON,
  readOkfBlock,
} from "./okf-block.ts";
import { describeError } from "./output.ts";
import { resolveBundleDirs } from "./repo-paths.ts";
import { listSigners } from "./signing-actors.ts";

/** What a repo's `okf.rules` says of the house rules. */
export type HouseRuleFacts = {
  /** Whether `okf.rules` is there at all. @example true */
  isSet: boolean;

  /**
   * The rules it sets, by name or through a preset, `"off"` included.
   *
   * @example `["tags-sorted"]`
   */
  names: readonly string[];

  /** How many rules it turns on. @example 1 */
  onCount: number;
};

/** What a repo holds, read once for every part's row. */
export type RepoFacts = {
  /**
   * The `okf` entry that's running, as an absolute path.
   *
   * @example "/repo/src/okf-bin.ts"
   */
  binPath: string;

  /**
   * The bundles `okf.bundles` names, from the repo root, empty when it names
   * none, or why they can't be used.
   *
   * @example `{ isOk: true, value: ["docs/decisions"] }`
   */
  bundles: Outcome<readonly string[]>;

  /**
   * The workflow callers `okf init` writes, as read.
   *
   * @example `{ isOk: true, value: { check: { kind: "absent" }, … } }`
   */
  callers: Outcome<CallerTargets>;

  /**
   * What the repo's workflow files do with okf.
   *
   * @example `{ calls: [], checks: [".github/workflows/ci.yml"] }`
   */
  ci: CiFacts;

  /**
   * The `okf` config, or why it can't be read.
   *
   * @example `{ isOk: true, value: { bundles: ["docs/decisions"], … } }`
   */
  config: Outcome<OkfConfig>;

  /**
   * The file that holds the okf config, or that `okf init` would write it
   * to: `package.json` unless there's none.
   *
   * @example "okf.config.json"
   */
  configTarget: ConfigSource;

  /**
   * The folders that look like bundles, from the repo root, when
   * `okf.bundles` names none.
   *
   * @example `["docs/decisions"]`
   */
  foundBundles: readonly string[];

  /**
   * What `okf.rules` says of the house rules.
   *
   * @example `{ isSet: true, names: ["tags-sorted"], onCount: 1 }`
   */
  houseRules: HouseRuleFacts;

  /**
   * How the repo has okf-tools.
   *
   * @example `{ comparison: "older", version: "0.5.0" }`
   */
  install: OkfInstall;

  /**
   * The repo's package manager.
   *
   * @example `{ add: "pnpm add -D", okf: "pnpm exec okf" }`
   */
  manager: PackageManager;

  /**
   * Whether the repo's `package.json` was read, is missing, or can't be
   * read as a JSON object.
   *
   * @example "read"
   */
  manifestState: "missing" | "read" | "unreadable";

  /** The command that runs the repo's okf. @example "pnpm exec okf" */
  okf: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The running version of okf-tools. @example "0.7.0" */
  running: string;

  /**
   * How `okf.config.json`'s `$schema` stands against the running release, or
   * `undefined` when there's none to judge.
   *
   * @example `{ heldLine: "0.8", order: "behind", runningLine: "0.9", … }`
   */
  schema: SchemaState | undefined;

  /** The GitHub logins `okf.signers` lists. @example `["jjloneman"]` */
  signers: readonly string[];

  /** The parts `okf.skip` leaves out. @example `["skills"]` */
  skippedParts: readonly InitPartName[];

  /**
   * The running release's stamp, or why it has none.
   *
   * @example `{ isOk: false, reason: "okf-tools 0.7.0 has no release stamp…" }`
   */
  stamp: Outcome<ReleaseStamp>;
};

/** The report asks for no caller, so it reads only those already there. */
const NO_CALLER: WorkflowsAsk = {
  isAsked: false,
  isDashboardAsked: false,
  signOffEnvironment: undefined,
};

/** The bundle folder a repo with none is told to start, as okf-tools' is. */
export const FIRST_BUNDLE = "docs/decisions";

/** Who signs off, where a step needs a name only the person knows. */
export const SIGNER_PLACEHOLDER = "human:YOUR-NAME";

/**
 * The `--bundle` flags a command needs in this repo: none once `okf.bundles`
 * names the bundles, or while the okf config can't be read.
 */
export function describeBundleFlags(facts: RepoFacts): string[] {
  if (!facts.config.isOk || (facts.config.value.bundles ?? []).length > 0) {
    return [];
  }

  const dirs =
    facts.foundBundles.length > 0 ? facts.foundBundles : [FIRST_BUNDLE];

  return dirs.flatMap((dir) => ["--bundle", quoteForShell(dir)]);
}

/** Build the `okf init` command that adds a part to this repo. */
export function describeInit(params: {
  /** What the repo holds. @example readRepoFacts(…) */
  facts: RepoFacts;

  /** The part's own flags. @example `["--workflows"]` */
  flags?: readonly string[];
}): string {
  const { facts, flags = [] } = params;

  return [
    facts.okf,
    "init",
    ...describeBundleFlags(facts),
    ...(describeBundleFlags(facts).length > 0 && !hasSigner(facts)
      ? ["--by", SIGNER_PLACEHOLDER]
      : []),
    ...flags,
  ].join(" ");
}

/** Whether the config names who signs off. */
export function hasSigner(facts: RepoFacts): boolean {
  return facts.config.isOk && facts.config.value.verifiedBy !== undefined;
}

/**
 * Name a setting as the config's file spells it, for a row: `bundles` in
 * `okf.config.json`, `okf.bundles` in `package.json`.
 */
export function nameSetting(params: {
  /** What the repo holds. @example readRepoFacts(…) */
  facts: RepoFacts;

  /** The setting. @example "bundles" */
  key: OkfSetting;
}): string {
  const { facts, key } = params;

  return facts.configTarget === CONFIG_FILE ? key : `okf.${key}`;
}

/** Read what a repo holds, once. */
export function readRepoFacts(params: {
  /** The `okf` entry that's running. @example "/repo/src/okf-bin.ts" */
  binPath: string;

  /** Read the running release's stamp. @example readReleaseStamp */
  readStamp: () => Outcome<ReleaseStamp>;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The running version of okf-tools. @example "0.7.0" */
  running: string;
}): RepoFacts {
  const { binPath, readStamp, repoRoot, running } = params;
  const read = attempt(() => readConfigFilesToWrite(repoRoot));
  const files: ConfigFiles = read.isOk
    ? read.value
    : { configFile: { kind: "absent" }, packageJson: { kind: "absent" } };
  const text =
    files.packageJson.kind === "text" ? files.packageJson.text : undefined;
  const manifest = parseManifest(text);
  const config = read.isOk ? readConfig({ files, manifest, text }) : read;
  const entry = findSourceEntry({ binPath, repoRoot });
  const isSource = entry !== undefined;
  const block = readOkfBlock(files);
  const signers = listSigners(files);
  const skippedParts = readSkippedParts(files);
  const manager = readPackageManager({ manifest, repoRoot });
  const stamp = readStamp();

  const bundles: Outcome<readonly string[]> = config.isOk
    ? attempt(() =>
        resolveBundleDirs({
          bundleDirs: selectBundleDirs({
            config: config.value,
            cwd: repoRoot,
            options: { bundles: [] },
            repoRoot,
          }),
          repoRoot,
        })
      )
    : config;

  const found: Outcome<readonly string[]> =
    bundles.isOk && bundles.value.length === 0
      ? findBundles(repoRoot)
      : { isOk: true, value: [] };

  return {
    binPath,
    bundles: found.isOk ? bundles : found,
    callers: attempt(() => readCallerTargets({ ask: NO_CALLER, repoRoot })),
    ci: readCi({ isSource, manifest, repoRoot }),
    config,
    configTarget: chooseConfigFile({
      files,
      source: block.isOk ? block.value.source : undefined,
    }),
    foundBundles: found.isOk ? found.value : [],
    houseRules: readHouseRuleFacts({
      config,
      rules: block.isOk ? block.value.block?.rules : undefined,
    }),
    install: readInstall({ isSource, manifest, repoRoot, running }),
    manager,
    manifestState: readManifestState({ isRead: read.isOk, manifest, text }),
    okf: isSource ? `node ${quoteForShell(entry)}` : manager.okf,
    repoRoot,
    running,

    // From the files as `okf init --check` reads them, not `files`, which is
    // empty when package.json is refused, so the two judge the same text.
    schema: readSchemaState({
      files: readConfigFiles(repoRoot),
      readStamp: () => stamp,
    }),
    signers: signers.isOk ? signers.value : [],
    skippedParts: skippedParts.isOk ? skippedParts.value : [],
    stamp,
  };
}

/** Run a read that may also throw, such as of a file with no permission. */
function attempt<T>(read: () => Outcome<T>): Outcome<T> {
  try {
    return read();
  } catch (error) {
    return { isOk: false, reason: describeError(error) };
  }
}

/**
 * Find the folders that look like bundles: each whose `index.md` declares an
 * `okf_version`, leaving out any inside another.
 */
function findBundles(repoRoot: string): Outcome<readonly string[]> {
  const listed = readWorkingPaths(repoRoot);

  if (!listed.isOk) {
    return listed;
  }

  const dirs = listed.value
    .filter((filePath) => path.posix.basename(filePath) === INDEX_FILE)
    .filter((filePath) => isBundleIndex(path.join(repoRoot, filePath)))
    .map((filePath) => path.posix.dirname(filePath));

  const outermost = dirs.filter(
    (dir) =>
      !dirs.some(
        (other) =>
          other !== dir && (other === "." || dir.startsWith(`${other}/`))
      )
  );

  return { isOk: true, value: outermost.sort() };
}

/** Whether an `index.md` declares an `okf_version`. */
function isBundleIndex(absolutePath: string): boolean {
  try {
    const version = readDeclaredVersion(readFileSync(absolutePath, "utf8"));

    return version.isOk && version.value !== undefined;
  } catch {
    return false;
  }
}

/** Parse `package.json`'s text, or `undefined` when it isn't an object. */
function parseManifest(
  text: string | undefined
): Record<string, unknown> | undefined {
  try {
    const manifest: unknown = JSON.parse(text ?? "");

    return isPlainObject(manifest) ? manifest : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Read the okf config, refusing a `package.json` that isn't an object while
 * it's where `okf init` would write the config.
 */
function readConfig(params: {
  /** The config files, as read. @example `{ configFile, packageJson }` */
  files: ConfigFiles;

  /** `package.json`, parsed, if it's an object. @example `{ name: "app" }` */
  manifest: Record<string, unknown> | undefined;

  /** `package.json`'s text, if it exists. @example `'{ "name": "app" }'` */
  text: string | undefined;
}): Outcome<OkfConfig> {
  const { files, manifest, text } = params;
  const config = readOkfConfig(files);

  if (!config.isOk) {
    return config;
  }

  return text === undefined ||
    manifest !== undefined ||
    config.config.source === CONFIG_FILE
    ? { isOk: true, value: config.config }
    : { isOk: false, reason: `${PACKAGE_JSON} must hold a JSON object.` };
}

/** Read which house rules `okf.rules` sets, and how many it turns on. */
function readHouseRuleFacts(params: {
  /** The config, or why it can't be read. @example readOkfConfig(…) */
  config: Outcome<OkfConfig>;

  /** `okf.rules` as the file holds it. @example `{ "tags-sorted": "warn" }` */
  rules: unknown;
}): HouseRuleFacts {
  const { config, rules } = params;
  const expanded = expandPreset(rules ?? {});

  return {
    isSet: rules !== undefined,
    names: expanded.isOk ? Object.keys(expanded.settings) : [],
    onCount: config.isOk ? Object.keys(config.value.rules).length : 0,
  };
}

/** Say whether `package.json` was read, is missing, or can't be read. */
function readManifestState(params: {
  /** Whether the file could be read, or is missing. @example true */
  isRead: boolean;

  /** The file, parsed, if it's an object. @example `{ name: "app" }` */
  manifest: Record<string, unknown> | undefined;

  /** The file's text, if it exists. @example `'{ "name": "app" }'` */
  text: string | undefined;
}): RepoFacts["manifestState"] {
  const { isRead, manifest, text } = params;

  if (manifest !== undefined) {
    return "read";
  }

  return isRead && text === undefined ? "missing" : "unreadable";
}
