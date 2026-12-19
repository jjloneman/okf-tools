/*
 * Write a repo's okf settings into the file that already holds them, by
 * position, so the rest of it keeps its text; `okf init` and `okf config`
 * share it.
 *
 * - `okf.config.json`: each changed setting is its own top-level member, so
 *   only that member's text changes.
 *
 * - `package.json`: each changed setting is a member of the `okf` object, so
 *   only that member's text changes too.
 *
 * - An `okf` member that `writeNestedJsonMember` can't edit in place, such as
 *   one that's missing, empty, on one line, or whose first setting doesn't
 *   start a line of its own one level in, is written again whole, in the
 *   file's layout.
 */

import { writeFileSync } from "node:fs";
import path from "node:path";

import type { Outcome } from "./outcome.ts";

import { writeJsonMember, writeNestedJsonMember } from "./json-member.ts";
import { isPlainObject } from "./json.ts";
import {
  CONFIG_FILE,
  type ConfigFiles,
  type ConfigSource,
  PACKAGE_JSON,
} from "./okf-block.ts";
import { describeError } from "./output.ts";

/** A config file's new text, as `writeSettings` plans it. */
export type SettingsWrite = {
  /** The file, from the repo root. @example "okf.config.json" */
  filePath: ConfigSource;

  /**
   * The file's new text, or `undefined` when no setting changes.
   *
   * @example `"{\n  \"bundles\": [\"docs\"]\n}\n"`
   */
  text: string | undefined;
};

/**
 * Write a config file's new text to disk.
 *
 * @returns nothing, or why it couldn't be written, saying the file may be
 *   left in part.
 */
export function writeConfigFile(params: {
  /** The file, from the repo root. @example "okf.config.json" */
  filePath: ConfigSource;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /** The file's new text. @example `"{}\n"` */
  text: string;
}): Outcome<undefined> {
  const { filePath, repoRoot, text } = params;

  try {
    writeFileSync(path.join(repoRoot, filePath), text);
  } catch (error) {
    return {
      isOk: false,
      reason: `Couldn't write ${filePath}: ${describeError(error)} If it was written in part, restore it from git before running again.`,
    };
  }

  return { isOk: true, value: undefined };
}

/**
 * Write settings into the text of the file that holds them: each changed one
 * as its own member of `okf.config.json`, or of `package.json`'s `okf`
 * object, else the whole `okf` member, which it adds when missing.
 *
 * @returns the new text, or `undefined` when no setting changes.
 */
export function writeHeldSettings(params: {
  /**
   * The settings to set, by key.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  changes: Readonly<Record<string, unknown>>;

  /**
   * The settings as the file holds them now.
   *
   * @example `{ bundles: ["docs"] }`
   */
  current: Readonly<Record<string, unknown>>;

  /** The file that holds them. @example "okf.config.json" */
  source: ConfigSource;

  /** The file's text. @example `'{ "bundles": ["docs"] }'` */
  text: string;
}): string | undefined {
  const { changes, current, source, text } = params;
  const changed = Object.entries(changes).filter(
    ([key, value]) => JSON.stringify(value) !== JSON.stringify(current[key])
  );

  if (changed.length === 0) {
    return undefined;
  }

  if (source === CONFIG_FILE) {
    return changed.reduce(
      (written, [key, value]) => writeJsonMember({ key, text: written, value }),
      text
    );
  }

  // The first edit decides: one that can't be made in place writes it whole.
  const inPlace = changed.reduce<string | undefined>(
    (written, [key, value]) =>
      written === undefined
        ? undefined
        : writeNestedJsonMember({ key, parent: "okf", text: written, value }),
    text
  );

  return (
    inPlace ??
    writeJsonMember({ key: "okf", text, value: { ...current, ...changes } })
  );
}

/**
 * Plan the new text of the file that holds the settings: `okf.config.json`
 * when there is one, else `package.json`, whose `okf` key it adds when
 * missing.
 *
 * @returns the file and its text, or `undefined` when neither file is there
 *   to hold them.
 */
export function writeSettings(params: {
  /**
   * The settings to set, by key.
   *
   * @example `{ bundles: ["docs/decisions"] }`
   */
  changes: Readonly<Record<string, unknown>>;

  /**
   * The settings as the file holds them now.
   *
   * @example `{ bundles: ["docs"] }`
   */
  current: Readonly<Record<string, unknown>>;

  /** The config files, as read. @example `{ configFile, packageJson }` */
  files: ConfigFiles;
}): Outcome<SettingsWrite> | undefined {
  const { changes, current, files } = params;
  const { configFile, packageJson } = files;

  if (configFile.kind === "text") {
    return {
      isOk: true,
      value: {
        filePath: CONFIG_FILE,
        text: writeHeldSettings({
          changes,
          current,
          source: CONFIG_FILE,
          text: configFile.text,
        }),
      },
    };
  }

  if (packageJson.kind !== "text") {
    return undefined;
  }

  if (!isPlainObject(JSON.parse(packageJson.text))) {
    return { isOk: false, reason: `${PACKAGE_JSON} must hold a JSON object.` };
  }

  return {
    isOk: true,
    value: {
      filePath: PACKAGE_JSON,
      text: writeHeldSettings({
        changes,
        current,
        source: PACKAGE_JSON,
        text: packageJson.text,
      }),
    },
  };
}
