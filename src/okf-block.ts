/*
 * Reads a repo's okf settings, its `okf` block, from the one file that
 * holds them: `okf.config.json`, or the `okf` key of `package.json`, never
 * both. Every reader, in a checkout and on GitHub, reads the two files'
 * states and passes them here, so they all give one verdict.
 *
 * - Only `okf.config.json`: its top-level keys are the settings, and its
 *   `$schema` key, which an editor reads, is no setting; only `okf init`
 *   reads it, to keep it on the running release.
 *
 * - Only an `okf` key in `package.json`: that object is the settings. A
 *   `package.json` whose top level isn't an object holds none, as before.
 *
 * - Neither: no settings, so flags alone configure a run.
 *
 * - Both, an `okf` key that is there counting even as `{}` or `null`, or
 *   either file unreadable: an error, since a setting edited in the file
 *   that lost would silently do nothing.
 */

import path from "node:path";

import type { OkfSetting } from "./okf-settings.ts";
import type { Outcome } from "./outcome.ts";

import { isPlainObject } from "./json.ts";
import { isTrivia, parseJsonc, tokenizeJsonc } from "./jsonc.ts";
import { describeError } from "./output.ts";

/** One file a repo's settings can come from, as a reader found it. */
export type ConfigFile =
  | {
      /** Nothing is at the path. @example "absent" */
      kind: "absent";
    }
  | {
      /** Something is at the path that can't be read. @example "unreadable" */
      kind: "unreadable";

      /**
       * Why, as a phrase that follows the file's name.
       *
       * @example "isn't a file"
       */
      reason: string;
    }
  | {
      /** The file was read. @example "text" */
      kind: "text";

      /** Its text. @example `'{ "bundles": ["docs"] }'` */
      text: string;
    };

/** Both files a repo's settings can come from, as a reader found them. */
export type ConfigFiles = {
  /** `okf.config.json` at the repo root. @example `{ kind: "absent" }` */
  configFile: ConfigFile;

  /**
   * `package.json` at the repo root.
   *
   * @example `{ kind: "text", text: '{ "okf": {} }' }`
   */
  packageJson: ConfigFile;
};

/** The file a repo's settings came from. */
export type ConfigSource = typeof CONFIG_FILE | typeof PACKAGE_JSON;

/** A repo's settings, unchecked, and the file they came from. */
export type OkfBlock = {
  /**
   * The settings, or `undefined` when neither file holds any.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  block: Partial<Record<OkfSetting, unknown>> | undefined;

  /**
   * The file they came from, or `undefined` with none.
   *
   * @example "okf.config.json"
   */
  source: ConfigSource | undefined;

  /**
   * The whole text of the file they came from, for a writer, or `undefined`
   * with none.
   *
   * @example `'{ "bundles": ["docs"] }'`
   */
  text: string | undefined;
};

/** The standalone config file, at the repo root. */
export const CONFIG_FILE = "okf.config.json";

/** The manifest whose `okf` key holds the settings otherwise. */
export const PACKAGE_JSON = "package.json";

/** The key an editor reads a JSON Schema from, which is no setting. */
export const SCHEMA_KEY = "$schema";

/** Joins setting names as a list in English, with "and" or with "or". */
const LISTS: Readonly<Record<"and" | "or", Intl.ListFormat>> = {
  and: new Intl.ListFormat("en", { type: "conjunction" }),
  or: new Intl.ListFormat("en", { type: "disjunction" }),
};

/**
 * The file that holds a repo's okf settings, or that `okf init` would write
 * them to: `package.json` when there is one, else `okf.config.json`.
 */
export function chooseConfigFile(params: {
  /** The repo's config files. @example `{ configFile, packageJson }` */
  files: ConfigFiles;

  /** The file the settings came from, if any. @example "package.json" */
  source: ConfigSource | undefined;
}): ConfigSource {
  const { files, source } = params;

  return (
    source ?? (files.packageJson.kind === "absent" ? CONFIG_FILE : PACKAGE_JSON)
  );
}

/**
 * Name a setting as the file it came from spells it, for a message, such as
 * "`bundles` in okf.config.json" or "`okf.bundles` in package.json"; with no
 * file, both, since either may hold it.
 */
export function describeSetting(params: {
  /** The setting. @example "bundles" */
  key: OkfSetting;

  /**
   * The repo's root, to name each file by its path, or `undefined` to name
   * it alone.
   *
   * @example "/repo"
   */
  repoRoot?: string | undefined;

  /** The file the settings came from, if any. @example "okf.config.json" */
  source: ConfigSource | undefined;
}): string {
  const { key, ...place } = params;

  return describeSettings({ join: "and", keys: [key], ...place });
}

/**
 * Name settings as the file they came from spells them, as
 * `describeSetting` names one, such as "`verifiedBy` and `signers` in
 * okf.config.json".
 */
export function describeSettings(params: {
  /** The word that joins the last two settings. @example "or" */
  join: "and" | "or";

  /** The settings, in order. @example ["verifiedBy", "signers"] */
  keys: readonly OkfSetting[];

  /**
   * The repo's root, to name each file by its path, or `undefined` to name
   * it alone.
   *
   * @example "/repo"
   */
  repoRoot?: string | undefined;

  /** The file the settings came from, if any. @example "okf.config.json" */
  source: ConfigSource | undefined;
}): string {
  const { join, keys, repoRoot, source } = params;

  /** Name each setting with a prefix, joined as a list. */
  const list = (prefix: string): string =>
    LISTS[join].format(keys.map((key) => `\`${prefix}${key}\``));

  const inConfigFile = `${list("")} in ${locate({ name: CONFIG_FILE, repoRoot })}`;
  const inPackage = `${list("okf.")} in ${locate({ name: PACKAGE_JSON, repoRoot })}`;

  switch (source) {
    case CONFIG_FILE: {
      return inConfigFile;
    }

    case PACKAGE_JSON: {
      return inPackage;
    }

    case undefined: {
      return `${inConfigFile}, or ${inPackage}`;
    }
  }
}

/** Read a repo's settings from both files, as this module's rules say. */
export function readOkfBlock(files: ConfigFiles): Outcome<OkfBlock> {
  const { configFile, packageJson } = files;

  if (configFile.kind === "unreadable") {
    return { isOk: false, reason: `${CONFIG_FILE} ${configFile.reason}.` };
  }

  if (packageJson.kind === "unreadable") {
    return { isOk: false, reason: `${PACKAGE_JSON} ${packageJson.reason}.` };
  }

  const manifest = readManifest(packageJson);

  if (!manifest.isOk) {
    return manifest;
  }

  const hasKey =
    isPlainObject(manifest.value) && Object.hasOwn(manifest.value, "okf");

  if (configFile.kind === "text") {
    return hasKey
      ? {
          isOk: false,
          reason: `Both ${CONFIG_FILE} and the \`okf\` key of ${PACKAGE_JSON} hold okf settings; keep one.`,
        }
      : readConfigFile(configFile.text);
  }

  // A manifest with the key was read as text, which the last test tells TS.
  if (
    !isPlainObject(manifest.value) ||
    !hasKey ||
    packageJson.kind !== "text"
  ) {
    return {
      isOk: true,
      value: { block: undefined, source: undefined, text: undefined },
    };
  }

  const block = manifest.value.okf;

  return isPlainObject(block)
    ? {
        isOk: true,
        value: { block, source: PACKAGE_JSON, text: packageJson.text },
      }
    : {
        isOk: false,
        reason: `\`okf\` in ${PACKAGE_JSON} must be an object.`,
      };
}

/** Name a file by its path in the repo, or alone with no repo root. */
function locate(params: {
  /** The file's name. @example "package.json" */
  name: string;

  /** The repo's root, if the message names it. @example "/repo" */
  repoRoot: string | undefined;
}): string {
  const { name, repoRoot } = params;

  return repoRoot === undefined ? name : path.join(repoRoot, name);
}

/**
 * Read `okf.config.json`'s text as JSON with comments holding an object.
 *
 * - A file holding no value, empty or only comments, holds no object, so it
 *   gets that reason rather than a parser's.
 */
function readConfigFile(text: string): Outcome<OkfBlock> {
  // A byte order mark is white space to `\s`, so it's trivia here too.
  if (tokenizeJsonc(text).every(isTrivia)) {
    return { isOk: false, reason: `${CONFIG_FILE} must hold a JSON object.` };
  }

  const parsed = parseJsonc(text);

  if (!parsed.isOk) {
    return {
      isOk: false,
      reason: `${CONFIG_FILE} isn't valid JSON with comments: ${parsed.reason}`,
    };
  }

  if (!isPlainObject(parsed.value)) {
    return { isOk: false, reason: `${CONFIG_FILE} must hold a JSON object.` };
  }

  const { [SCHEMA_KEY]: _schema, ...block } = parsed.value;

  return { isOk: true, value: { block, source: CONFIG_FILE, text } };
}

/** Parse `package.json`, or nothing when there's none. */
function readManifest(file: ConfigFile): Outcome<unknown> {
  if (file.kind !== "text") {
    return { isOk: true, value: undefined };
  }

  try {
    return { isOk: true, value: JSON.parse(file.text) as unknown };
  } catch (error) {
    return {
      isOk: false,
      reason: `${PACKAGE_JSON} isn't valid JSON: ${describeError(error)}`,
    };
  }
}
