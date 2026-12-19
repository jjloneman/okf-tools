/*
 * `okf config`'s edits of every setting but `displayNames`: what each one
 * writes, then the check that `okf verify` would still read the file.
 *
 * - Each edit plans the setting's whole new value from the config as read,
 *   then reads the planned file back as `okf verify` does, before writing
 *   anything, so it refuses what reading the setting would refuse, with the
 *   same message.
 *
 * - A value it can say more about first, such as an actor or a GitHub login,
 *   is checked before that, for a message that names the fault.
 *
 * - An edit that changes nothing writes nothing and says so.
 */

import path from "node:path";

import type { HeldConfig } from "./config-command.ts";
import type { OkfSetting } from "./okf-settings.ts";
import type {
  RuleLevel,
  SettingEdit,
  ValueSetting,
} from "./options/config-settings.ts";
import type { Outcome } from "./outcome.ts";
import type { Output } from "./output.ts";

import { normalizeActor, quoteEscaped } from "./actor.ts";
import { writeConfigFile, writeHeldSettings } from "./config-write.ts";
import { readOkfConfig } from "./config.ts";
import { EXIT_CODES, type ExitCode } from "./exit-codes.ts";
import { toPathKey } from "./git.ts";
import {
  HOUSE_RULE_NAMES,
  type HouseRulesResult,
  readHouseRules,
} from "./house-rules-config.ts";
import { isPlainObject } from "./json.ts";
import { checkSignerActor } from "./named-actor.ts";
import { CONFIG_FILE, type ConfigFiles, describeSetting } from "./okf-block.ts";
import { resolveBundleDirs, toRepoPath } from "./repo-paths.ts";
import { isLogin } from "./signing-actors.ts";

/** What an edit sets, and what it says. */
type SettingPlan = {
  /** What it says once the value is written. @example "Added …" */
  done: string;

  /** The setting. @example "bundles" */
  key: OkfSetting;

  /**
   * What it says when the value is already so.
   *
   * @example "`bundles` in okf.config.json already lists \"docs\"; …"
   */
  unchanged: string;

  /** The setting's new value. @example ["docs/decisions"] */
  value: unknown;
};

/** The `okf.skip` part that leaves `.gitattributes` alone. */
const MERGE_DRIVER_PART = "merge-driver";

/**
 * Edit one setting other than `displayNames`, in the file that holds the
 * config, and say what changed.
 */
export function editSetting(params: {
  /** The directory the command was run from. @example "/repo/docs" */
  cwd: string;

  /** The edit. @example `{ item: "docs", kind: "add-item", … }` */
  edit: SettingEdit;

  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** Where the run prints. @example `createOutput("okf")` */
  output: Output;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): ExitCode {
  const { cwd, edit, held, output, repoRoot } = params;
  const plan = planSettingEdit({ cwd, edit, held, repoRoot });

  if (!plan.isOk) {
    output.error(plan.reason);

    return EXIT_CODES.failure;
  }

  const { done, key, unchanged, value } = plan.value;
  const { block, files, source } = held;
  const text = writeHeldSettings({
    changes: { [key]: value },
    current: block,
    source,
    text: held.text,
  });

  if (text === undefined) {
    output.info(unchanged);

    return EXIT_CODES.ok;
  }

  const planned: ConfigFiles =
    source === CONFIG_FILE
      ? { ...files, configFile: { kind: "text", text } }
      : { ...files, packageJson: { kind: "text", text } };
  const reread = readOkfConfig(planned);

  if (!reread.isOk) {
    output.error(reread.reason);

    return EXIT_CODES.failure;
  }

  const written = writeConfigFile({ filePath: source, repoRoot, text });

  if (!written.isOk) {
    output.error(written.reason);

    return EXIT_CODES.failure;
  }

  output.info(`${done} Updated ${source}; nothing is committed.`);

  return EXIT_CODES.ok;
}

/** Say how a bundle's path reads from the repo root, for comparing two. */
function keyBundle(params: {
  /** The bundle, as an absolute path. @example "/repo/docs/" */
  absolutePath: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): string | undefined {
  const relativePath = toRepoPath(params);

  return relativePath === undefined ? undefined : toPathKey(relativePath);
}

/** Plan `bundles add` or `bundles remove`. */
function planBundles(params: {
  /** The directory the command was run from. @example "/repo/docs" */
  cwd: string;

  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** Whether the folder is added, or else removed. @example true */
  isAdded: boolean;

  /** The folder, as typed. @example "decisions" */
  item: string;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<SettingPlan> {
  const { cwd, held, isAdded, item, repoRoot } = params;
  const { block, source } = held;
  const setting = describeSetting({ key: "bundles", source });
  const current = readList(block.bundles);
  const absolutePath = path.resolve(cwd, item);
  const keyOf = (bundle: string): string | undefined =>
    keyBundle({ absolutePath: path.resolve(repoRoot, bundle), repoRoot });
  const initNote = readList(block.skip).includes(MERGE_DRIVER_PART)
    ? ""
    : " Run okf init to update the okf lines in .gitattributes.";

  if (isAdded) {
    const resolved = resolveBundleDirs({
      bundleDirs: [absolutePath],
      repoRoot,
    });

    if (!resolved.isOk) {
      return resolved;
    }

    // One folder in gives one folder out, spelled as git matches it.
    const listed = new Set(current.map((each) => keyOf(each)));
    const added = resolved.value.filter((each) => !listed.has(keyOf(each)));
    const shown = resolved.value.map((each) => quoteEscaped(each)).join(", ");

    return {
      isOk: true,
      value: {
        done: `Added ${shown} to ${setting}.${initNote}`,
        key: "bundles",
        unchanged: `${setting} already lists ${shown}; nothing to add.`,
        value: added.length === 0 ? block.bundles : [...current, ...added],
      },
    };
  }

  const key = keyBundle({ absolutePath, repoRoot });

  if (key === undefined) {
    return {
      isOk: false,
      reason: `${absolutePath} is outside the repo at ${repoRoot}.`,
    };
  }

  const kept = current.filter((each) => keyOf(each) !== key);
  const shown = quoteEscaped(key);

  if (kept.length === 0 && current.length > 0) {
    return {
      isOk: false,
      reason: `${shown} is the only bundle in ${setting}; add another before removing it, since okf needs one.`,
    };
  }

  return {
    isOk: true,
    value: {
      done: `Removed ${shown} from ${setting}.${initNote}`,
      key: "bundles",
      unchanged: `${setting} doesn't list ${shown}; nothing to remove.`,
      value: kept.length === current.length ? block.bundles : kept,
    },
  };
}

/** Plan `exclude add` or `exclude remove`. */
function planExclude(params: {
  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** Whether the glob is added, or else removed. @example true */
  isAdded: boolean;

  /** The glob, from the repo root. @example "drafts/**" */
  item: string;
}): SettingPlan {
  const { held, isAdded, item } = params;
  const { block, source } = held;
  const setting = describeSetting({ key: "exclude", source });
  const current = readList(block.exclude);
  const isListed = current.includes(item);
  const shown = quoteEscaped(item);

  if (isAdded) {
    return {
      done: `Added ${shown} to ${setting}.`,
      key: "exclude",
      unchanged: `${setting} already lists ${shown}; nothing to add.`,
      value: isListed ? block.exclude : [...current, item],
    };
  }

  return {
    done: `Removed ${shown} from ${setting}.`,
    key: "exclude",
    unchanged: `${setting} doesn't list ${shown}; nothing to remove.`,
    value: isListed ? current.filter((each) => each !== item) : block.exclude,
  };
}

/** Plan `rules set <rule> <level>`. */
function planRule(params: {
  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** The level. @example "warn" */
  level: RuleLevel;

  /** The rule's name, as typed. @example "tags-sorted" */
  rule: string;
}): Outcome<SettingPlan> {
  const { held, level, rule } = params;
  const { block, source } = held;
  const setting = describeSetting({ key: "rules", source });

  if (!HOUSE_RULE_NAMES.some((name) => name === rule)) {
    return {
      isOk: false,
      reason: `${setting}: there's no house rule ${quoteEscaped(rule)}; they're ${HOUSE_RULE_NAMES.join(", ")}.`,
    };
  }

  const value = setRuleLevel({ current: block.rules, level, rule });
  const after = readHouseRules({ source, value });

  if (!after.isOk) {
    return after;
  }

  const before = readHouseRules({ source, value: block.rules });
  const isSame = showRules(before) === showRules(after);

  return {
    isOk: true,
    value: {
      done: `${setting} now sets ${rule} to ${level}.`,
      key: "rules",
      unchanged: `${setting} already runs ${rule} that way; nothing to change.`,
      value: isSame ? block.rules : value,
    },
  };
}

/** Plan an edit of one setting, or say why it can't be made. */
function planSettingEdit(params: {
  /** The directory the command was run from. @example "/repo/docs" */
  cwd: string;

  /** The edit. @example `{ item: "docs", kind: "add-item", … }` */
  edit: SettingEdit;

  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** The repo's root, as an absolute path. @example "/repo" */
  repoRoot: string;
}): Outcome<SettingPlan> {
  const { cwd, edit, held, repoRoot } = params;

  switch (edit.kind) {
    case "add-item":
    case "remove-item": {
      const isAdded = edit.kind === "add-item";

      return edit.setting === "bundles"
        ? planBundles({ cwd, held, isAdded, item: edit.item, repoRoot })
        : {
            isOk: true,
            value: planExclude({ held, isAdded, item: edit.item }),
          };
    }
    case "add-signer":
      return planSignerAdd({ actor: edit.actor, held, login: edit.login });
    case "remove-signer":
      return {
        isOk: true,
        value: planSignerRemove({ held, login: edit.login }),
      };
    case "set-rule":
      return planRule({ held, level: edit.level, rule: edit.rule });
    case "set-value":
      return planValue({ held, setting: edit.setting, value: edit.value });
  }
}

/** Plan `signers add <login> <actor>`. */
function planSignerAdd(params: {
  /** The actor, as typed. @example "human:jjloneman" */
  actor: string;

  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** The GitHub login, as typed. @example "jjloneman" */
  login: string;
}): Outcome<SettingPlan> {
  const { actor, held, login } = params;
  const { block, source } = held;
  const setting = describeSetting({ key: "signers", source });

  if (!isLogin(login)) {
    return {
      isOk: false,
      reason: `${quoteEscaped(login)} isn't a GitHub login: up to 39 letters, digits and single hyphens, with no hyphen first or last, and an optional _shortcode suffix.`,
    };
  }

  const refused = checkSignerActor(actor);

  if (refused !== undefined) {
    return { isOk: false, reason: refused };
  }

  const key = normalizeActor(actor);
  const signers = readSigners(block.signers);
  const listed = Object.entries(signers).find(
    ([each]) => each.toLowerCase() === login.toLowerCase()
  );
  const shown = quoteEscaped(key);

  if (listed !== undefined && normalizeActor(listed[1]) !== key) {
    const [listedLogin, listedActor] = listed;

    return {
      isOk: false,
      reason: `${setting} already lets ${listedLogin} sign off as ${quoteEscaped(listedActor)}; run okf config signers remove ${listedLogin} first to change it.`,
    };
  }

  return {
    isOk: true,
    value: {
      done: `${setting} now lets ${login} sign off as ${shown}. A sign-off on GitHub reads it from the default branch, so it counts there once this is merged.`,
      key: "signers",
      unchanged: `${setting} already lets ${listed?.[0] ?? login} sign off as ${shown}; nothing to change.`,
      value:
        listed === undefined ? { ...signers, [login]: key } : block.signers,
    },
  };
}

/** Plan `signers remove <login>`, matching the login whatever its case. */
function planSignerRemove(params: {
  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** The GitHub login, as typed. @example "JJLoneman" */
  login: string;
}): SettingPlan {
  const { held, login } = params;
  const { block, source } = held;
  const setting = describeSetting({ key: "signers", source });
  const entries = Object.entries(readSigners(block.signers));
  const kept = entries.filter(
    ([each]) => each.toLowerCase() !== login.toLowerCase()
  );
  const shown = quoteEscaped(login);

  return {
    done: `Removed ${shown} from ${setting}.`,
    key: "signers",
    unchanged: `${setting} doesn't list ${shown}; nothing to remove.`,
    value:
      kept.length === entries.length ? block.signers : Object.fromEntries(kept),
  };
}

/** Plan `<setting> set <value>` for a setting with a single value. */
function planValue(params: {
  /** The config, as read. @example `{ block: {}, source, text, … }` */
  held: HeldConfig;

  /** The setting. @example "style" */
  setting: ValueSetting;

  /** The value, as typed. @example "block" */
  value: string;
}): Outcome<SettingPlan> {
  const { held, setting, value } = params;
  const named = describeSetting({ key: setting, source: held.source });

  const refused =
    setting === "verifiedBy" ? checkSignerActor(value) : undefined;

  if (refused !== undefined) {
    return { isOk: false, reason: refused };
  }

  const stored = setting === "verifiedBy" ? normalizeActor(value) : value;
  const shown = quoteEscaped(stored);

  return {
    isOk: true,
    value: {
      done: `${named} is now ${shown}.`,
      key: setting,
      unchanged: `${named} is already ${shown}; nothing to change.`,
      value: stored,
    },
  };
}

/** Read a list setting, already checked, or none when it's unset. */
function readList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((each): each is string => typeof each === "string")
    : [];
}

/** Read `okf.signers`, already checked, or none when it's unset. */
function readSigners(value: unknown): Readonly<Record<string, string>> {
  return isPlainObject(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string"
        )
      )
    : {};
}

/**
 * Set one rule's level in `okf.rules`, keeping its options and every other
 * rule, on top of a preset named alone.
 */
function setRuleLevel(params: {
  /** `okf.rules`, already checked. @example "recommended" */
  current: unknown;

  /** The level. @example "warn" */
  level: RuleLevel;

  /** The rule's name. @example "tags-sorted" */
  rule: string;
}): Readonly<Record<string, unknown>> {
  const { current, level, rule } = params;

  if (typeof current === "string") {
    return { extends: current, [rule]: level };
  }

  const settings = isPlainObject(current) ? current : {};
  const existing = settings[rule];
  const options: unknown = Array.isArray(existing) ? existing[1] : undefined;

  return {
    ...settings,
    [rule]: options === undefined ? level : [level, options],
  };
}

/** Show a read of `okf.rules` with its keys sorted, to compare two reads. */
function showRules(read: HouseRulesResult): string {
  return JSON.stringify(read, (_key, value: unknown) =>
    isPlainObject(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([left], [right]) =>
            left.localeCompare(right)
          )
        )
      : value
  );
}
