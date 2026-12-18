/*
 * The `okf config` subcommands that edit a setting other than
 * `displayNames`: which verbs each setting takes, and the words each verb
 * reads.
 *
 * - A setting's verbs follow its shape: a list takes `add` and `remove`, a
 *   map from login to actor `add` and `remove`, a single value `set`, and
 *   `rules` `set <rule> <level>`.
 */

import type { Outcome } from "../outcome.ts";

/** The settings a list's `add` and `remove` edit. */
export type ListSetting = (typeof LIST_SETTINGS)[number];

/** The levels `rules set` takes. */
export type RuleLevel = (typeof RULE_LEVELS)[number];

/** One edit of a setting other than `displayNames`. */
export type SettingEdit =
  | {
      /**
       * `okf config <value> set`: set a single value.
       *
       * @example "set-value"
       */
      kind: "set-value";

      /** The setting. @example "style" */
      setting: ValueSetting;

      /** Its new value. @example "block" */
      value: string;
    }
  | {
      /**
       * `okf config rules set`: set a house rule's level.
       *
       * @example "set-rule"
       */
      kind: "set-rule";

      /** The level. @example "warn" */
      level: RuleLevel;

      /** The rule's name. @example "tags-sorted" */
      rule: string;
    }
  | {
      /**
       * `okf config signers remove`: take a login out.
       *
       * @example "remove-signer"
       */
      kind: "remove-signer";

      /** The GitHub login, in any case. @example "JJLoneman" */
      login: string;
    }
  | {
      /**
       * The folder or glob, as typed.
       *
       * @example "docs/decisions"
       */
      item: string;

      /**
       * `okf config <list> add`: add an item to a list.
       *
       * @example "add-item"
       */
      kind: "add-item";

      /** The list. @example "bundles" */
      setting: ListSetting;
    }
  | {
      /**
       * The folder or glob, as typed.
       *
       * @example "docs/decisions"
       */
      item: string;

      /**
       * `okf config <list> remove`: take an item out of a list.
       *
       * @example "remove-item"
       */
      kind: "remove-item";

      /** The list. @example "exclude" */
      setting: ListSetting;
    }
  | {
      /** The actor it signs as. @example "human:jjloneman" */
      actor: string;

      /**
       * `okf config signers add`: map a GitHub login to an actor.
       *
       * @example "add-signer"
       */
      kind: "add-signer";

      /** The GitHub login. @example "jjloneman" */
      login: string;
    };

/** The settings with a single value, which `set` edits. */
export type ValueSetting = (typeof VALUE_SETTINGS)[number];

/** The settings that are lists. */
export const LIST_SETTINGS = ["bundles", "exclude"] as const;

/** The levels `rules set` takes, as the config spells them. */
export const RULE_LEVELS = ["off", "warn", "error"] as const;

/** The settings with a single value. */
export const VALUE_SETTINGS = ["drafts", "style", "verifiedBy"] as const;

/** What each list's one argument is called, for a message. */
const ITEM_NAMES: Readonly<Record<ListSetting, string>> = {
  bundles: "folder",
  exclude: "glob",
};

/**
 * Read the words after a setting other than `displayNames` into its edit.
 *
 * @returns the edit, why the words can't be run, or `undefined` when the
 *   setting isn't one these edits cover.
 */
export function parseSettingEdit(params: {
  /** The words after the verb. @example ["docs/decisions"] */
  rest: readonly string[];

  /** The setting, as typed. @example "bundles" */
  setting: string;

  /** The verb, if any. @example "add" */
  verb: string | undefined;
}): Outcome<SettingEdit> | undefined {
  const { rest, setting, verb } = params;

  if (isListSetting(setting)) {
    return parseListEdit({ rest, setting, verb });
  }

  if (isValueSetting(setting)) {
    return parseValueEdit({ rest, setting, verb });
  }

  if (setting === "signers") {
    return parseSignerEdit({ rest, verb });
  }

  return setting === "rules" ? parseRuleEdit({ rest, verb }) : undefined;
}

/** Say a verb is missing or unknown, naming the ones the setting takes. */
function describeBadVerb(params: {
  /** The setting. @example "bundles" */
  setting: string;

  /** The verb, if any. @example "set" */
  verb: string | undefined;

  /** The verbs it takes. @example "add or remove" */
  verbs: string;
}): Outcome<never> {
  const { setting, verb, verbs } = params;

  return {
    isOk: false,
    reason:
      verb === undefined
        ? `Name what to do with ${setting}: ${verbs}.`
        : `Unknown subcommand: ${setting} ${verb}. Use ${verbs}.`,
  };
}

/** Whether a setting is a list. */
function isListSetting(setting: string): setting is ListSetting {
  return LIST_SETTINGS.some((each) => each === setting);
}

/** Whether a level is one `rules set` takes. */
function isRuleLevel(level: string): level is RuleLevel {
  return RULE_LEVELS.some((each) => each === level);
}

/** Whether a setting has a single value. */
function isValueSetting(setting: string): setting is ValueSetting {
  return VALUE_SETTINGS.some((each) => each === setting);
}

/** Read a list's `add` or `remove` and its one item. */
function parseListEdit(params: {
  /** The words after the verb. @example ["docs/decisions"] */
  rest: readonly string[];

  /** The list. @example "bundles" */
  setting: ListSetting;

  /** The verb, if any. @example "add" */
  verb: string | undefined;
}): Outcome<SettingEdit> {
  const { rest, setting, verb } = params;

  if (verb !== "add" && verb !== "remove") {
    return describeBadVerb({ setting, verb, verbs: "add or remove" });
  }

  const [item, ...extra] = rest;
  const itemName = ITEM_NAMES[setting];

  // An empty word would read as the folder the command runs from.
  if (item === undefined || item === "" || extra.length > 0) {
    return {
      isOk: false,
      reason:
        setting === "exclude"
          ? `Pass one glob to ${setting} ${verb}, in quotes, so the shell doesn't expand it.`
          : `Pass one ${itemName} to ${setting} ${verb}.`,
    };
  }

  return {
    isOk: true,
    value: {
      item,
      kind: verb === "add" ? "add-item" : "remove-item",
      setting,
    },
  };
}

/** Read `rules set <rule> <level>`. */
function parseRuleEdit(params: {
  /** The words after the verb. @example ["tags-sorted", "warn"] */
  rest: readonly string[];

  /** The verb, if any. @example "set" */
  verb: string | undefined;
}): Outcome<SettingEdit> {
  const { rest, verb } = params;

  if (verb !== "set") {
    return describeBadVerb({ setting: "rules", verb, verbs: "set" });
  }

  const [rule, level, ...extra] = rest;

  if (rule === undefined || level === undefined || extra.length > 0) {
    return {
      isOk: false,
      reason: `Pass a rule and its level to rules set, such as tags-sorted warn; the levels are ${RULE_LEVELS.join(", ")}.`,
    };
  }

  return isRuleLevel(level)
    ? { isOk: true, value: { kind: "set-rule", level, rule } }
    : {
        isOk: false,
        reason: `Unknown level: ${level}. Use ${RULE_LEVELS.join(", ")}; options are edited in the file.`,
      };
}

/** Read `signers add <login> <actor>` or `signers remove <login>`. */
function parseSignerEdit(params: {
  /** The words after the verb. @example ["jjloneman", "human:jjloneman"] */
  rest: readonly string[];

  /** The verb, if any. @example "add" */
  verb: string | undefined;
}): Outcome<SettingEdit> {
  const { rest, verb } = params;

  if (verb === "remove") {
    const [login, ...extra] = rest;

    return login === undefined || extra.length > 0
      ? { isOk: false, reason: "Pass one GitHub login to signers remove." }
      : { isOk: true, value: { kind: "remove-signer", login } };
  }

  if (verb !== "add") {
    return describeBadVerb({
      setting: "signers",
      verb,
      verbs: "add or remove",
    });
  }

  const [login, actor, ...extra] = rest;

  return login === undefined || actor === undefined || extra.length > 0
    ? {
        isOk: false,
        reason:
          "Pass a GitHub login and the actor it signs as to signers add, such as jjloneman human:jjloneman.",
      }
    : { isOk: true, value: { actor, kind: "add-signer", login } };
}

/** Read a single value's `set` and its value. */
function parseValueEdit(params: {
  /** The words after the verb. @example ["block"] */
  rest: readonly string[];

  /** The setting. @example "style" */
  setting: ValueSetting;

  /** The verb, if any. @example "set" */
  verb: string | undefined;
}): Outcome<SettingEdit> {
  const { rest, setting, verb } = params;

  if (verb !== "set") {
    return describeBadVerb({ setting, verb, verbs: "set" });
  }

  const [value, ...extra] = rest;

  return value === undefined || extra.length > 0
    ? { isOk: false, reason: `Pass one value to ${setting} set.` }
    : { isOk: true, value: { kind: "set-value", setting, value } };
}
