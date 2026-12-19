/*
 * `okf config`: lists a repo's okf settings, or edits one in the file that
 * holds them, committing nothing.
 *
 * - `list` reads the settings unchecked, so one `okf verify` refuses can
 *   still be seen, and escapes each value for the terminal, since a pull
 *   request can put any text in them.
 *
 * - An edit reads the whole config as `okf verify` does, refusing to write
 *   over one it would refuse; `displayNames set` and `remove` check the
 *   actor and the name they write with its rules, and every other setting's
 *   edit is checked in `config-edits.ts`, so an edit never leaves a config
 *   it can't read.
 *
 * - Every other entry keeps its key, its name and its place; the actor's
 *   entry is found composed (NFC), so one typed another way is replaced
 *   rather than doubled.
 */

import type { ConfigOptions } from "./options/config.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import {
  describeBadActor,
  escapeUnwritable,
  isActor,
  normalizeActor,
  quoteEscaped,
} from "./actor.ts";
import { editSetting } from "./config-edits.ts";
import { readConfigFiles, readConfigFilesToWrite } from "./config-files.ts";
import { writeConfigFile, writeHeldSettings } from "./config-write.ts";
import { readOkfConfig } from "./config.ts";
import { checkDisplayName } from "./display-name-rule.ts";
import { describeSigner } from "./display-names.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { findRepoRoot } from "./git.ts";
import { isPlainObject } from "./json.ts";
import { checkDisplayNameActor } from "./named-actor.ts";
import {
  type ConfigFiles,
  type ConfigSource,
  describeSetting,
  type OkfBlock,
  PACKAGE_JSON,
  readOkfBlock,
} from "./okf-block.ts";
import { OKF_SETTINGS } from "./okf-settings.ts";

/** The config an edit writes into, as read and checked. */
export type HeldConfig = {
  /**
   * The settings as the file holds them.
   *
   * @example `{ displayNames: { "human:a": "A" } }`
   */
  block: Readonly<Record<string, unknown>>;

  /**
   * Both files, as read, to check a planned text against.
   *
   * @example `{ configFile: { kind: "absent" }, packageJson }`
   */
  files: ConfigFiles;

  /** The file that holds them. @example "okf.config.json" */
  source: ConfigSource;

  /** The file's text. @example `'{ "displayNames": {} }'` */
  text: string;

  /**
   * The actor `okf verify` signs as, unchecked, if set.
   *
   * @example "human:jjloneman"
   */
  verifiedBy: string | undefined;
};

/**
 * The reason a held-config read gives when neither file holds a config,
 * which `okf config`, `okf verify`'s display-name question and
 * `okf migrate-names` print.
 */
const NO_CONFIG =
  "No okf config yet: neither okf.config.json nor the `okf` key of package.json holds one. To write the config, run okf init --bundle <dir>, naming the folder that holds the records.";

/** What an edit adds to a config it can't read. */
const FIX_BY_HAND = "Fix it by hand, then run okf config again.";

/**
 * Read `displayNames`' entries in order, and where the actor's is, matching
 * each key composed (NFC), so `okf config` and `okf verify`'s question agree
 * on whether an actor has one.
 */
export function readDisplayNameEntries(params: {
  /**
   * The settings as the file holds them.
   *
   * @example `{ displayNames: { "human:a": "A" } }`
   */
  block: Readonly<Record<string, unknown>>;

  /** The actor, composed (NFC). @example "human:a" */
  key: string;
}): {
  /** The map's entries, in order. @example `[["human:a", "A"]]` */
  entries: (readonly [string, unknown])[];

  /** The actor's entry's place, or `-1` when it has none. @example 0 */
  index: number;
} {
  const { block, key } = params;
  const { displayNames } = block;
  const entries = Object.entries(
    isPlainObject(displayNames) ? displayNames : {}
  );

  return {
    entries,
    index: entries.findIndex(([each]) => normalizeActor(each) === key),
  };
}

/**
 * Read the config an edit writes into: both files as `okf init` reads them,
 * then the settings as `okf verify` checks them.
 *
 * @returns the config, or why it can't be edited: a file can't be read, a
 *   setting is refused, or there's no config yet.
 */
export function readHeldConfig(repoRoot: string): Outcome<HeldConfig> {
  const files = readConfigFilesToWrite(repoRoot);

  if (!files.isOk) {
    return files;
  }

  const read = readOkfBlock(files.value);

  if (!read.isOk) {
    return { isOk: false, reason: `${read.reason} ${FIX_BY_HAND}` };
  }

  // Once the files read, only a refused setting fails the checked read.
  const config = readOkfConfig(files.value);

  if (!config.isOk) {
    return { isOk: false, reason: `${config.reason} ${FIX_BY_HAND}` };
  }

  const { source, text }: OkfBlock = read.value;

  return source === undefined || text === undefined
    ? { isOk: false, reason: NO_CONFIG }
    : {
        isOk: true,
        value: {
          block: config.block,
          files: files.value,
          source,
          text,
          verifiedBy: config.config.verifiedBy,
        },
      };
}

/** Run `okf config` in the repo the directory is in. */
export function runConfig(params: {
  /** The directory the command was run from. @example "/repo" */
  cwd: string;

  /** What the run was asked to do. @example `{ kind: "list" }` */
  options: ConfigOptions;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;
}): ExitCode {
  const { cwd, options, output } = params;
  const root = findRepoRoot(cwd);

  if (!root.isOk) {
    output.error(root.reason);

    return EXIT_CODES.failure;
  }

  if (options.kind === "list") {
    return listConfig({ output, repoRoot: root.value });
  }

  const held = readHeldConfig(root.value);

  if (!held.isOk) {
    output.error(held.reason);

    return EXIT_CODES.failure;
  }

  return options.kind === "edit-setting"
    ? editSetting({
        cwd,
        edit: options.edit,
        held: held.value,
        output,
        repoRoot: root.value,
      })
    : editDisplayNames({
        held: held.value,
        options,
        output,
        repoRoot: root.value,
      });
}

/**
 * Give an actor's `displayNames` entry a value, in place when it has one and
 * last when it doesn't, keeping every other entry as it is.
 *
 * @returns the map's new entries, in order.
 */
export function setDisplayNameEntry(params: {
  /**
   * The settings as the file holds them.
   *
   * @example `{ displayNames: { "human:a": "A" } }`
   */
  block: Readonly<Record<string, unknown>>;

  /** The actor, composed (NFC). @example "human:a" */
  key: string;

  /** The name, composed (NFC), or `null` for username only. @example "A" */
  value: null | string;
}): (readonly [string, unknown])[] {
  const { block, key, value } = params;
  const { entries, index } = readDisplayNameEntries({ block, key });
  const entry = [key, value] as const;

  return index === -1
    ? [...entries, entry]
    : entries.map((each, position) => (position === index ? entry : each));
}

/** Name the file the settings came from, for `list`'s first line. */
function describeSource(source: ConfigSource): string {
  return source === PACKAGE_JSON
    ? `the \`okf\` key of ${PACKAGE_JSON}`
    : source;
}

/**
 * Set or remove the actor's entry in `displayNames`, writing the file only
 * when the map changes.
 */
function editDisplayNames(params: {
  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /**
   * The edit.
   *
   * @example `{ actor: undefined, kind: "set-display-name", name: "A" }`
   */
  options: Exclude<
    ConfigOptions,
    {
      /**
       * `okf config list`, which edits nothing, or another setting's edit.
       *
       * @example "list"
       */
      kind: "edit-setting" | "list";
    }
  >;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): ExitCode {
  const { held, options, output, repoRoot } = params;
  const { block, source } = held;
  const setting = describeSetting({ key: "displayNames", source });
  const actor = options.actor ?? held.verifiedBy;

  if (actor === undefined) {
    output.error(
      `No actor to name: pass --actor <actor>, or set ${describeSetting({ key: "verifiedBy", source })}.`
    );

    return EXIT_CODES.failure;
  }

  if (!isActor(actor)) {
    output.error(describeBadActor(actor));

    return EXIT_CODES.failure;
  }

  const key = normalizeActor(actor);
  const { entries, index } = readDisplayNameEntries({ block, key });
  const shown = quoteEscaped(key);

  if (options.kind === "remove-display-name") {
    const absent = `${setting} has no entry for ${shown}; nothing to remove.`;

    if (index === -1) {
      output.info(absent);

      return EXIT_CODES.ok;
    }

    // Taking an entry out always changes the map, so `unchanged` never prints.
    return writeDisplayNames({
      done: `Removed ${shown} from ${setting}.`,
      entries: entries.filter((_entry, position) => position !== index),
      held,
      output,
      repoRoot,
      unchanged: absent,
    });
  }

  // Checked after remove, which is how a key in the old form is taken out.
  const refused = checkDisplayNameActor(actor);

  if (refused !== undefined) {
    output.error(refused);

    return EXIT_CODES.failure;
  }

  const { name } = options;
  const reason = name === null ? undefined : checkDisplayName(name);

  if (name !== null && reason !== undefined) {
    output.error(
      name.trim() === ""
        ? "A display name can't be blank; pass --none for an actor shown by username only."
        : `${quoteEscaped(name)} can't be a display name: it ${reason}.`
    );

    return EXIT_CODES.failure;
  }

  const value = name === null ? null : name.normalize("NFC");

  return writeDisplayNames({
    done:
      value === null
        ? `${setting} now shows ${shown} by username only.`
        : `${setting} now shows ${describeSigner({ by: key, displayName: value })}.`,
    entries: setDisplayNameEntry({ block, key, value }),
    held,
    output,
    repoRoot,
    unchanged: `${setting} already gives ${shown} that; nothing to change.`,
  });
}

/**
 * Print every setting, its value and the file it came from, writing
 * nothing: each of `OKF_SETTINGS` in order, then any other key, marked.
 */
function listConfig(params: {
  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): ExitCode {
  const { output, repoRoot } = params;
  const read = readOkfBlock(readConfigFiles(repoRoot));

  if (!read.isOk) {
    output.error(read.reason);

    return EXIT_CODES.failure;
  }

  const { block, source } = read.value;

  if (block === undefined || source === undefined) {
    output.info(NO_CONFIG);

    return EXIT_CODES.ok;
  }

  const known: ReadonlySet<string> = new Set(OKF_SETTINGS);
  const settings: Readonly<Record<string, unknown>> = block;

  output.info(`The okf config is in ${describeSource(source)}:`);

  for (const key of OKF_SETTINGS) {
    output.info(`  ${key}: ${showValue(settings[key])}`);
  }

  for (const [key, value] of Object.entries(settings)) {
    if (!known.has(key)) {
      output.info(
        `  ${escapeUnwritable(JSON.stringify(key))}: ${showValue(value)} (not an okf setting)`
      );
    }
  }

  return EXIT_CODES.ok;
}

/** Show a setting's value on one line of a terminal, or that it's unset. */
function showValue(value: unknown): string {
  return value === undefined
    ? "not set"
    : escapeUnwritable(JSON.stringify(value));
}

/**
 * Write the new `displayNames` map, or nothing when it's the same, and say
 * what changed.
 *
 * - The map passes `okf verify`'s rule (`checkDisplayNames`) without a
 *   second check: the rest of it already did, in `readOkfConfig`, and the
 *   actor and name were checked before, the actor matched composed.
 */
function writeDisplayNames(params: {
  /** The line that says what changed. @example "Removed \"human:a\"." */
  done: string;

  /** The map's entries, in order. @example `[["human:a", "A"]]` */
  entries: readonly (readonly [string, unknown])[];

  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;

  /**
   * The line that says nothing changed.
   *
   * @example "`displayNames` in okf.config.json already gives …"
   */
  unchanged: string;
}): ExitCode {
  const { done, entries, held, output, repoRoot, unchanged } = params;
  const { block, source } = held;
  const text = writeHeldSettings({
    changes: { displayNames: Object.fromEntries(entries) },
    current: block,
    source,
    text: held.text,
  });

  if (text === undefined) {
    output.info(unchanged);

    return EXIT_CODES.ok;
  }

  const written = writeConfigFile({ filePath: source, repoRoot, text });

  if (!written.isOk) {
    output.error(written.reason);

    return EXIT_CODES.failure;
  }

  output.info(`${done} Updated ${source}; nothing is committed.`);

  return EXIT_CODES.ok;
}
