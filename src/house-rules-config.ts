/*
 * Reading `okf.rules`, the house rules a repo turns on, for `config.ts`.
 *
 * - A name, level or option it doesn't know is refused, so a typo can't
 *   silently turn a rule off.
 */

import { expandPreset } from "./house-rules-preset.ts";
import { isPlainObject } from "./json.ts";
import { hasScheme } from "./markdown.ts";
import { type ConfigSource, describeSetting } from "./okf-block.ts";

/** How loud a house rule is once turned on. */
export type HouseLevel = (typeof HOUSE_LEVELS)[number];

/** A house rule's name. */
export type HouseRuleName = (typeof HOUSE_RULE_NAMES)[number];

/** The house rules a repo turned on, from `okf.rules`. */
export type HouseRules = {
  /**
   * A record no line in its nearest `index.md` links to.
   *
   * @example "warn"
   */
  "index-entry-missing"?: HouseLevel;

  /**
   * An index line out of the order `okf index` sorts by.
   *
   * @example "warn"
   */
  "index-entry-order"?: HouseLevel;

  /**
   * An index line whose title or description differs from its record's.
   *
   * @example "error"
   */
  "index-entry-stale"?: HouseLevel;

  /**
   * An issue a record's body cites as `#N` with no link to it under `url`.
   *
   * @example `{ level: "error", url: "https://github.com/o/r/issues/" }`
   */
  "issue-links"?: {
    /**
     * How loud it is.
     *
     * @example "error"
     */
    level: HouseLevel;

    /**
     * The URL an issue's number follows, ending in `/`.
     *
     * @example "https://github.com/o/r/issues/"
     */
    url: string;
  };

  /**
   * Top-level keys out of the order `order` lists, the keys it doesn't list
   * after the ones it does.
   *
   * @example `{ level: "warn", order: ["type", "title", "description"] }`
   */
  "key-order"?: {
    /** How serious a finding is. @example "warn" */
    level: HouseLevel;

    /** The keys, in the order they belong. @example ["type", "title"] */
    order: readonly string[];
  };

  /**
   * Link reference definitions ending a record's body, out of order by label.
   *
   * @example "error"
   */
  "link-definitions-sorted"?: HouseLevel;

  /**
   * A `sources` entry no footnote in the body cites by its `id`.
   *
   * @example "warn"
   */
  "source-uncited"?: HouseLevel;

  /**
   * A `sources` entry whose `id` sorts before the one above it.
   *
   * @example "error"
   */
  "sources-sorted"?: HouseLevel;

  /**
   * How many tags a record has, at least `min` and at most `max`.
   *
   * @example `{ level: "warn", max: 10, min: 5 }`
   */
  "tags-count"?: {
    /** How serious a finding is. @example "warn" */
    level: HouseLevel;

    /** The most tags a record may have. @example 10 */
    max: number;

    /** The fewest tags a record may have. @example 5 */
    min: number;
  };

  /**
   * A tag that isn't kebab-case.
   *
   * @example "error"
   */
  "tags-kebab-case"?: HouseLevel;

  /**
   * How `tags` is written: a block list, a flow list, or either.
   *
   * @example `{ layout: "block", level: "warn" }`
   */
  "tags-layout"?: {
    /** How `tags` must be written. @example "block" */
    layout: TagsLayout;

    /** How serious a finding is. @example "warn" */
    level: HouseLevel;
  };

  /**
   * A record with no tags.
   *
   * @example "warn"
   */
  "tags-required"?: HouseLevel;

  /**
   * Tags out of alphabetical order.
   *
   * @example "error"
   */
  "tags-sorted"?: HouseLevel;

  /**
   * A tag outside the repo's vocabulary.
   *
   * @example `{ level: "error", tags: ["checks", "cli"] }`
   */
  "tags-vocabulary"?: {
    /** How serious a finding is. @example "error" */
    level: HouseLevel;

    /** The tags a record may use. @example ["checks", "cli"] */
    tags: readonly string[];
  };

  /**
   * A top-level `title` or `description` written unquoted, or one there or
   * in a `sources` entry that a ` #` cuts short.
   *
   * @example "error"
   */
  "text-quoted"?: HouseLevel;

  /**
   * A `by` or `at` in `generated` or a `verified` event written unquoted.
   *
   * @example "error"
   */
  "trust-quoted"?: HouseLevel;

  /**
   * A record no current sign-off covers that isn't a draft.
   *
   * @example "error"
   */
  "unsigned-not-draft"?: HouseLevel;

  /**
   * A `[[wikilink]]` in a body, which OKF doesn't read as a link (§6.1).
   *
   * @example "warn"
   */
  wikilink?: HouseLevel;
};

/** `okf.rules`, or why it can't be read. */
export type HouseRulesResult =
  | {
      /**
       * Whether it could be read; `false` here.
       *
       * @example false
       */
      isOk: false;

      /**
       * Why not, naming the rule.
       *
       * @example "`okf.rules` in package.json names no rule \"tag-case\"."
       */
      reason: string;
    }
  | {
      /**
       * Whether it could be read; `true` here.
       *
       * @example true
       */
      isOk: true;

      /**
       * The rules turned on.
       *
       * @example `{ "tags-sorted": "error" }`
       */
      rules: HouseRules;
    };

/** How `tags` must be written under `tags-layout`. */
export type TagsLayout = (typeof TAGS_LAYOUTS)[number];

/** The levels a house rule takes once turned on. */
export const HOUSE_LEVELS = ["error", "warn"] as const;

/**
 * Every house rule's name, in the order `okf.rules` errors list them.
 *
 * - It's the one list of names: `house-rules.ts`'s table is keyed by it, and
 *   a test checks `HouseRules` has the same keys, so a rule missing from any
 *   of the three fails the typecheck.
 *
 * - It lives here, not beside the table, so reading `okf.rules` never loads
 *   the rules themselves.
 */
export const HOUSE_RULE_NAMES = [
  "index-entry-missing",
  "index-entry-order",
  "index-entry-stale",
  "issue-links",
  "key-order",
  "link-definitions-sorted",
  "source-uncited",
  "sources-sorted",
  "tags-count",
  "tags-kebab-case",
  "tags-layout",
  "tags-required",
  "tags-sorted",
  "tags-vocabulary",
  "text-quoted",
  "trust-quoted",
  "unsigned-not-draft",
  "wikilink",
] as const;

/** The layouts `tags-layout` takes. */
export const TAGS_LAYOUTS = ["any", "block", "flow"] as const;

/** `tags-count`'s bounds when it's turned on without them. */
const DEFAULT_TAG_COUNT = { max: 10, min: 5 } as const;

/** The options each rule takes; a rule not listed takes none. */
export const RULE_OPTIONS: Readonly<
  Partial<Record<HouseRuleName, readonly string[]>>
> = {
  "issue-links": ["url"],
  "key-order": ["order"],
  "tags-count": ["max", "min"],
  "tags-layout": ["layout"],
  "tags-vocabulary": ["tags"],
};

/**
 * Read `okf.rules`: each rule's level, `off`, `warn` or `error`, or a
 * `[level, options]` pair, as ESLint takes them, on top of the preset it
 * names, if any.
 *
 * - A rule set to `off`, like one not named, isn't run.
 *
 * - A name, level or option it doesn't know is refused, so a typo can't
 *   silently turn a rule off.
 */
export function readHouseRules(params: {
  /** The file the settings came from, if any. @example "package.json" */
  source: ConfigSource | undefined;

  /** The value, unchecked. @example `{ "tags-sorted": "error" }` */
  value: unknown;
}): HouseRulesResult {
  const { source, value } = params;

  if (value === undefined) {
    return { isOk: true, rules: {} };
  }

  const setting = describeSetting({ key: "rules", source });
  const expanded = expandPreset(value);

  if (!expanded.isOk) {
    return { isOk: false, reason: `${setting} ${expanded.reason}` };
  }

  const rules: Record<string, unknown> = {};

  for (const [name, ruleSetting] of Object.entries(expanded.settings)) {
    const read = readHouseRule({ name, setting: ruleSetting });

    if (!read.isOk) {
      return { isOk: false, reason: `${setting}: ${read.reason}` };
    }

    if (read.rule !== undefined) {
      rules[name] = read.rule;
    }
  }

  // Each value was read against its own name's shape.
  return { isOk: true, rules };
}

/** Whether a value is a whole number of at least zero. */
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Whether a name is a house rule's. */
function isHouseRuleName(name: string): name is HouseRuleName {
  return HOUSE_RULE_NAMES.some((known) => known === name);
}

/** Whether a value is a level a house rule takes, `off` included. */
function isLevel(value: unknown): value is "off" | HouseLevel {
  return value === "off" || HOUSE_LEVELS.some((level) => level === value);
}

/** Read one rule's setting, or `undefined` for `off`, or why it's refused. */
function readHouseRule(params: {
  /** The rule's name, as written in the config. @example "tags-sorted" */
  name: string;

  /** Its setting, as written. @example "warn" */
  setting: unknown;
}):
  | {
      /** Whether the setting was read; `false` here. @example false */
      isOk: false;

      /**
       * Why it was refused.
       *
       * @example `there's no house rule "tag-count"; they're …`
       */
      reason: string;
    }
  | {
      /** Whether the setting was read; `true` here. @example true */
      isOk: true;

      /** The rule's setting, read against its own shape. @example "warn" */
      rule: HouseRules[HouseRuleName];
    } {
  const { name, setting } = params;

  if (!isHouseRuleName(name)) {
    return {
      isOk: false,
      reason: `there's no house rule "${name}"; they're ${HOUSE_RULE_NAMES.join(", ")}.`,
    };
  }

  const [level, options = {}, ...extra] = Array.isArray(setting)
    ? (setting as unknown[])
    : [setting];

  if (!isLevel(level) || extra.length > 0 || !isPlainObject(options)) {
    return {
      isOk: false,
      reason: `"${name}" must be "off", "warn", "error", or [level, { options }].`,
    };
  }

  const allowed = RULE_OPTIONS[name] ?? [];
  const unknown = Object.keys(options).find((key) => !allowed.includes(key));

  if (unknown !== undefined) {
    return {
      isOk: false,
      reason: `"${name}" takes ${allowed.length === 0 ? "no options" : `only ${allowed.join(", ")}`}, not "${unknown}".`,
    };
  }

  if (level === "off") {
    return { isOk: true, rule: undefined };
  }

  return readRuleOptions({ level, name, options });
}

/** Read a turned-on rule's options against its own shape. */
function readRuleOptions(params: {
  /** The rule's level, already read. @example "warn" */
  level: HouseLevel;

  /** The rule's name. @example "tags-count" */
  name: HouseRuleName;

  /** The rule's options, as written. @example `{ max: 10, min: 5 }` */
  options: Record<string, unknown>;
}):
  | {
      /** Whether the setting was read; `false` here. @example false */
      isOk: false;

      /**
       * Why it was refused.
       *
       * @example `"tags-count" takes a whole-number min and max, …`
       */
      reason: string;
    }
  | {
      /** Whether the setting was read; `true` here. @example true */
      isOk: true;

      /** The rule's setting, read against its own shape. @example "warn" */
      rule: HouseRules[HouseRuleName];
    } {
  const { level, name, options } = params;

  if (name === "issue-links") {
    const { url } = options;

    return typeof url === "string" && hasScheme(url) && url.endsWith("/")
      ? { isOk: true, rule: { level, url } }
      : {
          isOk: false,
          reason: `"issue-links" needs the URL an issue's number follows, ending in "/", as [level, { "url": "https://github.com/<owner>/<repo>/issues/" }].`,
        };
  }

  if (name === "key-order") {
    const { order } = options;

    return Array.isArray(order) &&
      order.length > 0 &&
      order.every((key) => typeof key === "string") &&
      new Set(order).size === order.length
      ? { isOk: true, rule: { level, order } }
      : {
          isOk: false,
          reason: `"key-order" needs its keys, each once, as [level, { "order": [...] }].`,
        };
  }

  if (name === "tags-count") {
    const { max = DEFAULT_TAG_COUNT.max, min = DEFAULT_TAG_COUNT.min } =
      options;

    return isCount(min) && isCount(max) && min <= max
      ? { isOk: true, rule: { level, max, min } }
      : {
          isOk: false,
          reason: `"tags-count" takes a whole-number min and max, min no more than max.`,
        };
  }

  if (name === "tags-layout") {
    const { layout = "any" } = options;

    return TAGS_LAYOUTS.some((known) => known === layout)
      ? { isOk: true, rule: { layout: layout as TagsLayout, level } }
      : {
          isOk: false,
          reason: `"tags-layout" takes a layout of ${TAGS_LAYOUTS.join(", ")}.`,
        };
  }

  if (name === "tags-vocabulary") {
    const { tags } = options;

    return Array.isArray(tags) &&
      tags.length > 0 &&
      tags.every((tag) => typeof tag === "string")
      ? { isOk: true, rule: { level, tags } }
      : {
          isOk: false,
          reason: `"tags-vocabulary" needs its tags, as [level, { "tags": [...] }].`,
        };
  }

  return { isOk: true, rule: level };
}
