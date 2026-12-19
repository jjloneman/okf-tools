import { OKF_SETTINGS, type OkfSetting } from "../okf-settings.ts";
import { parseSettingEdit, type SettingEdit } from "./config-settings.ts";
import {
  type CommandFlags,
  type ParsedArgs,
  readCommandLine,
} from "./shared.ts";

/** What an `okf config` run was asked to do. */
export type ConfigOptions =
  | {
      /**
       * `okf config list`: print every setting and the file it came from.
       *
       * @example "list"
       */
      kind: "list";
    }
  | {
      /**
       * The actor whose entry changes, from `--actor`, or `undefined` for
       * the one `okf verify` signs as.
       *
       * @example "human:TrazomGnagflow1756"
       */
      actor: string | undefined;

      /**
       * `okf config displayNames remove`: delete the actor's entry.
       *
       * @example "remove-display-name"
       */
      kind: "remove-display-name";
    }
  | {
      /**
       * The actor whose entry changes, from `--actor`, or `undefined` for
       * the one `okf verify` signs as.
       *
       * @example "human:TrazomGnagflow1756"
       */
      actor: string | undefined;

      /**
       * `okf config displayNames set`: give the actor a name, or none.
       *
       * @example "set-display-name"
       */
      kind: "set-display-name";

      /**
       * The name, or `null` from `--none`, for an actor shown by username
       * only.
       *
       * @example "Wolfgang Amadeus Mozart"
       */
      name: null | string;
    }
  | {
      /**
       * The edit of a setting other than `displayNames`.
       *
       * @example `{ item: "docs", kind: "add-item", setting: "bundles" }`
       */
      edit: SettingEdit;

      /**
       * `okf config <setting> <verb>`: edit one setting.
       *
       * @example "edit-setting"
       */
      kind: "edit-setting";
    };

/** How to call `okf config`, printed for `--help` and after a usage error. */
export const CONFIG_USAGE = `usage: okf config list
       okf config displayNames set <name> [--actor <actor>]
       okf config displayNames set --none [--actor <actor>]
       okf config displayNames remove [--actor <actor>]
       okf config bundles add|remove <folder>
       okf config exclude add|remove '<glob>'
       okf config signers add <login> <actor>
       okf config signers remove <login>
       okf config drafts|style|verifiedBy set <value>
       okf config rules set <rule> off|warn|error

Lists the okf config, or edits one setting in the file that holds it,
okf.config.json or the \`okf\` key of package.json. It commits nothing.

subcommands:
  list            print every setting, its value and the file it came
                  from, writing nothing
  displayNames set <name>
                  give the actor the display name a sign-off writes beside
                  it; quote a name with spaces, and pass -- before a name
                  that starts with -
  displayNames set --none
                  record that the actor has no display name, so it's shown
                  by username only
  displayNames remove
                  delete the actor's entry, so a sign-off writes no
                  display name beside it
  bundles add|remove <folder>
                  add or remove a bundle, a folder from where you run it,
                  stored from the repo root; the last one can't be
                  removed; run okf init after, to refresh the okf lines
                  in .gitattributes
  exclude add|remove '<glob>'
                  add or remove a glob of files the bundles leave out, from
                  the repo root wherever you run it; quote it, so the
                  shell doesn't expand it
  signers add <login> <actor>
                  let a GitHub login sign off from a pull request, as the
                  actor; a sign-off from GitHub reads it from the default
                  branch, so it counts there once merged
  signers remove <login>
                  take a login out, matched whatever its case
  drafts set allow|block|warn
                  set what okf check does with a draft record; delete the
                  key by hand to go back to a notice
  style set <style>
                  set how a new sign-off is laid out: match, inline or
                  block
  verifiedBy set <actor>
                  set the actor okf verify signs as
  rules set <rule> off|warn|error
                  set a house rule's level, over any preset; issue-links,
                  key-order and tags-vocabulary need their options in the
                  file first

options:
  --actor <actor> with displayNames: the actor whose entry changes
                  (default: \`verifiedBy\`, who okf verify signs as)
  --help, -h      print this help

An edit refuses a value okf verify would refuse, and changes nothing when
the config can't be read. It writes the whole value of the setting it
edits, in okf.config.json or in the \`okf\` value of package.json, in the
file's own layout, so a comment inside that value is lost; every other
setting keeps its text, unless the first setting of the \`okf\` value
doesn't start a line of its own, one level in, when it's written again
whole.

An agent runs an edit only when the person asks, with the values they gave,
and never names itself in \`signers\` or \`verifiedBy\`; \`okf guide\` prints
the rules.`;

/** `okf config`'s flags, which `readCommandLine` reads. */
const CONFIG_FLAGS = {
  actor: { type: "string" },
  help: { short: "h", type: "boolean" },
  none: { type: "boolean" },
} as const satisfies CommandFlags;

/** The setting whose edits take `--actor` and `--none`, as its config key. */
const DISPLAY_NAMES: OkfSetting = "displayNames";

/** The setting `okf init --skip` writes, which `okf config` doesn't edit. */
const SKIP: OkfSetting = "skip";

/** The settings `okf config` edits, for a message. */
const EDITABLE_SETTINGS: string = OKF_SETTINGS.filter(
  (setting) => setting !== SKIP
).join(", ");

/** Read `okf config`'s command line into options, or say why it can't run. */
export function parseConfigArgs(
  args: readonly string[]
): ParsedArgs<ConfigOptions> {
  const read = readCommandLine({ args, flags: CONFIG_FLAGS });

  if (read.kind !== "line") {
    return read;
  }

  const { positionals, values } = read.line;
  const [setting, verb, ...rest] = positionals;
  const { actor } = values;
  const isNone = values.none === true;

  if (setting === undefined) {
    return {
      kind: "invalid",
      message: "Name a subcommand: list, or a setting such as displayNames.",
    };
  }

  if (setting === "list") {
    return verb === undefined && actor === undefined && !isNone
      ? { kind: "options", options: { kind: "list" } }
      : { kind: "invalid", message: "okf config list takes nothing more." };
  }

  if (setting !== DISPLAY_NAMES) {
    return readSettingEdit({
      isFlagged: actor !== undefined || isNone,
      rest,
      setting,
      verb,
    });
  }

  if (verb === "remove") {
    return rest.length === 0 && !isNone
      ? { kind: "options", options: { actor, kind: "remove-display-name" } }
      : {
          kind: "invalid",
          message:
            "okf config displayNames remove takes no name and no --none; pass --actor to name another actor.",
        };
  }

  if (verb !== "set") {
    return {
      kind: "invalid",
      message:
        verb === undefined
          ? "Name what to do with displayNames: set or remove."
          : `Unknown subcommand: displayNames ${verb}. Use set or remove.`,
    };
  }

  return readSet({ actor, isNone, names: rest });
}

/** Say why a setting can't be edited, pointing a near miss at its key. */
function describeUnknownSetting(setting: string): string {
  if (setting.replaceAll("-", "").toLowerCase() === "displaynames") {
    return `Unknown subcommand: ${setting}. Use displayNames, the setting's key as the config spells it.`;
  }

  if (setting.toLowerCase() === SKIP) {
    return "okf init --skip <part> sets skip; to stop skipping a part, take it out of skip in the okf config by hand.";
  }

  const near = OKF_SETTINGS.find(
    (each) => each.toLowerCase() === setting.toLowerCase()
  );

  return near === undefined
    ? `Unknown subcommand: ${setting}. Use list, or a setting: ${EDITABLE_SETTINGS}.`
    : `Unknown subcommand: ${setting}. Use ${near}, the setting's key as the config spells it.`;
}

/** Read `displayNames set`'s name, or `--none`, which takes its place. */
function readSet(params: {
  /** `--actor`, if passed. @example "human:a" */
  actor: string | undefined;

  /** Whether `--none` was passed. @example false */
  isNone: boolean;

  /** The words after `set`. @example ["Wolfgang Amadeus Mozart"] */
  names: readonly string[];
}): ParsedArgs<ConfigOptions> {
  const { actor, isNone, names } = params;
  const [name, ...extra] = names;

  if (isNone) {
    return name === undefined
      ? {
          kind: "options",
          options: { actor, kind: "set-display-name", name: null },
        }
      : {
          kind: "invalid",
          message: "Pass a name or --none, not both.",
        };
  }

  if (name === undefined) {
    return {
      kind: "invalid",
      message:
        "Name the display name, or pass --none for an actor shown by username only.",
    };
  }

  return extra.length === 0
    ? { kind: "options", options: { actor, kind: "set-display-name", name } }
    : {
        kind: "invalid",
        message: `Pass the name as one argument, in quotes, such as "${names.join(" ")}".`,
      };
}

/**
 * Read a setting's edit, other than `displayNames`'s, refusing the flags
 * only `displayNames` takes.
 */
function readSettingEdit(params: {
  /** Whether `--actor` or `--none` was passed. @example false */
  isFlagged: boolean;

  /** The words after the verb. @example ["docs/decisions"] */
  rest: readonly string[];

  /** The setting, as typed. @example "bundles" */
  setting: string;

  /** The verb, if any. @example "add" */
  verb: string | undefined;
}): ParsedArgs<ConfigOptions> {
  const { isFlagged, rest, setting, verb } = params;
  const edit = parseSettingEdit({ rest, setting, verb });

  if (edit === undefined) {
    return { kind: "invalid", message: describeUnknownSetting(setting) };
  }

  if (isFlagged) {
    return {
      kind: "invalid",
      message: `--actor and --none go with displayNames only, not ${setting}.`,
    };
  }

  return edit.isOk
    ? { kind: "options", options: { edit: edit.value, kind: "edit-setting" } }
    : { kind: "invalid", message: edit.reason };
}
