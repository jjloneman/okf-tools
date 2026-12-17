/*
 * The presets: the house rules a repo turns on with one setting, such as
 * `"rules": "recommended"`, or `"extends": "recommended"` with its own
 * settings on top.
 *
 * - `recommended` holds the rules whose fix `okf check --fix` runs safely with
 *   no one watching, and that keep a sign-off, each at `error`, so a repo that
 *   adopts it learns of drift in CI and clears it with one fix run.
 *
 * - `unsigned-not-draft` is its one exception, since no fix can sign a record
 *   off: without it, a record no one signed off merges as settled. It finds
 *   nothing until the repo names a signer.
 *
 * - `recommended-tags` adds the tag rules that need no list of the repo's own,
 *   for a repo that wants every record tagged. No fix can choose a tag, so
 *   it's a preset of its own.
 *
 * - Other rules that need a person's judgment, such as a tag vocabulary, or a
 *   repo's own option, such as `issue-links`' URL, stay opt-in.
 *
 * - A preset is expanded before `okf.rules` is read rule by rule, so every
 *   reader sees plain settings and refuses a bad override as it would any
 *   setting.
 */

import { isPlainObject } from "./json.ts";

/** The `recommended` preset's settings, which `recommended-tags` adds to. */
const RECOMMENDED: Readonly<Record<string, unknown>> = {
  "index-entry-missing": "error",
  "index-entry-order": "error",
  "index-entry-stale": "error",
  "key-order": [
    "error",
    { order: ["type", "title", "description", "resource", "tags"] },
  ],
  "link-definitions-sorted": "error",
  "sources-sorted": "error",
  "tags-layout": ["error", { layout: "block" }],
  "tags-sorted": "error",
  "text-quoted": "error",
  "trust-quoted": "error",
  "unsigned-not-draft": "error",
};

/** The presets `okf.rules` can name, by name. */
export const HOUSE_PRESETS: Readonly<
  Record<string, Readonly<Record<string, unknown>>>
> = {
  recommended: RECOMMENDED,
  "recommended-tags": {
    ...RECOMMENDED,
    "tags-count": ["error", { max: 10, min: 5 }],
    "tags-kebab-case": "error",
    "tags-required": "error",
  },
};

/** The presets' names, as a message offers them. */
const PRESET_CHOICES = Object.keys(HOUSE_PRESETS)
  .map((name) => `"${name}"`)
  .join(" or ");

/**
 * Expand `okf.rules` into one setting per rule: a preset's name, an object
 * that `extends` one, or an object of settings as it is.
 *
 * - A setting on top of a preset's wins, as ESLint reads its configs: a level
 *   alone keeps the preset's options, `[level, options]` replaces them, and
 *   `"off"` turns the rule off.
 */
export function expandPreset(value: unknown):
  | {
      /** Whether it could be expanded; `false` here. @example false */
      isOk: false;

      /**
       * Why not.
       *
       * @example `must name a preset in "extends", such as "recommended".`
       */
      reason: string;
    }
  | {
      /** Whether it could be expanded; `true` here. @example true */
      isOk: true;

      /**
       * Each rule's setting, as written or from the preset.
       *
       * @example `{ "tags-sorted": "error" }`
       */
      settings: Record<string, unknown>;
    } {
  if (typeof value === "string") {
    return readPreset(value);
  }

  if (!isPlainObject(value)) {
    return {
      isOk: false,
      reason: `must be ${PRESET_CHOICES}, or an object of rule levels.`,
    };
  }

  const { extends: name, ...own } = value;

  if (name === undefined) {
    return { isOk: true, settings: own };
  }

  if (typeof name !== "string") {
    return {
      isOk: false,
      reason: `must name a preset in "extends", such as "recommended".`,
    };
  }

  const preset = readPreset(name);

  if (!preset.isOk) {
    return preset;
  }

  const settings = { ...preset.settings };

  for (const [rule, setting] of Object.entries(own)) {
    settings[rule] = overrideSetting({ base: settings[rule], setting });
  }

  return { isOk: true, settings };
}

/**
 * A setting on top of a preset's: a level alone keeps the preset's options,
 * since a repo that only turns a rule down to `warn` still wants its order or
 * layout.
 */
function overrideSetting(params: {
  /**
   * The preset's setting, if it names the rule.
   *
   * @example `["error", { layout: "block" }]`
   */
  base: unknown;

  /** The repo's own setting. @example "warn" */
  setting: unknown;
}): unknown {
  const { base, setting } = params;

  return Array.isArray(base) && typeof setting === "string" && setting !== "off"
    ? [setting, ...(base as unknown[]).slice(1)]
    : setting;
}

/** Read a preset by its name, or why there's none by that name. */
function readPreset(name: string):
  | {
      /** Whether there's one; `false` here. @example false */
      isOk: false;

      /** Why not. @example `names no preset "strict"; …` */
      reason: string;
    }
  | {
      /** Whether there's one; `true` here. @example true */
      isOk: true;

      /** Its settings. @example `{ "tags-sorted": "error" }` */
      settings: Record<string, unknown>;
    } {
  const preset = Object.hasOwn(HOUSE_PRESETS, name)
    ? HOUSE_PRESETS[name]
    : undefined;

  return preset === undefined
    ? {
        isOk: false,
        reason: `names no preset "${name}"; use ${PRESET_CHOICES}.`,
      }
    : { isOk: true, settings: { ...preset } };
}
