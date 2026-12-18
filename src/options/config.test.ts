import { describe, expect, test } from "vitest";

import { parseConfigArgs } from "./config.ts";

describe("parseConfigArgs", () => {
  test.each([
    {
      args: ["list"],
      description: "list",
      expected: { kind: "list" },
    },
    {
      args: ["displayNames", "set", "Wolfgang Amadeus Mozart"],
      description: "a name for the signer",
      expected: {
        actor: undefined,
        kind: "set-display-name",
        name: "Wolfgang Amadeus Mozart",
      },
    },
    {
      args: ["displayNames", "set", "--actor", "human:a", "--", "-A-"],
      description: "a name after --, for another actor",
      expected: { actor: "human:a", kind: "set-display-name", name: "-A-" },
    },
    {
      args: ["displayNames", "set", "--none"],
      description: "--none",
      expected: { actor: undefined, kind: "set-display-name", name: null },
    },
    {
      args: ["displayNames", "remove", "--actor", "human:a"],
      description: "remove, for another actor",
      expected: { actor: "human:a", kind: "remove-display-name" },
    },
    {
      args: ["bundles", "add", "docs/decisions"],
      description: "bundles add",
      expected: {
        edit: { item: "docs/decisions", kind: "add-item", setting: "bundles" },
        kind: "edit-setting",
      },
    },
    {
      args: ["exclude", "remove", "drafts/**"],
      description: "exclude remove",
      expected: {
        edit: { item: "drafts/**", kind: "remove-item", setting: "exclude" },
        kind: "edit-setting",
      },
    },
    {
      args: ["signers", "add", "jjloneman", "human:jjloneman"],
      description: "signers add",
      expected: {
        edit: {
          actor: "human:jjloneman",
          kind: "add-signer",
          login: "jjloneman",
        },
        kind: "edit-setting",
      },
    },
    {
      args: ["signers", "remove", "JJLoneman"],
      description: "signers remove",
      expected: {
        edit: { kind: "remove-signer", login: "JJLoneman" },
        kind: "edit-setting",
      },
    },
    {
      args: ["style", "set", "block"],
      description: "style set",
      expected: {
        edit: { kind: "set-value", setting: "style", value: "block" },
        kind: "edit-setting",
      },
    },
    {
      args: ["rules", "set", "tags-sorted", "off"],
      description: "rules set",
      expected: {
        edit: { kind: "set-rule", level: "off", rule: "tags-sorted" },
        kind: "edit-setting",
      },
    },
  ])("reads $description", ({ args, expected }) => {
    // Given/When/Then - the options
    expect(parseConfigArgs(args)).toStrictEqual({
      kind: "options",
      options: expected,
    });
  });

  test.each([
    {
      args: [],
      description: "no subcommand",
      message: "Name a subcommand: list, or a setting such as displayNames.",
    },
    {
      args: ["list", "all"],
      description: "a word after list",
      message: "okf config list takes nothing more.",
    },
    {
      args: ["list", "--actor", "human:a"],
      description: "--actor on list",
      message: "okf config list takes nothing more.",
    },
    {
      args: ["list", "--none"],
      description: "--none on list",
      message: "okf config list takes nothing more.",
    },
    {
      args: ["display-names", "set", "A"],
      description: "the setting spelled another way",
      message:
        "Unknown subcommand: display-names. Use displayNames, the setting's key as the config spells it.",
    },
    {
      args: ["skip", "add", "workflows"],
      description: "skip, which okf init --skip sets",
      message:
        "okf init --skip <part> sets skip; to stop skipping a part, take it out of skip in the okf config by hand.",
    },
    {
      args: ["Skip"],
      description: "skip in another case",
      message:
        "okf init --skip <part> sets skip; to stop skipping a part, take it out of skip in the okf config by hand.",
    },
    {
      args: ["bundles", "add", ""],
      description: "an empty folder",
      message: "Pass one folder to bundles add.",
    },
    {
      args: ["bundles", "remove", ""],
      description: "an empty folder to remove",
      message: "Pass one folder to bundles remove.",
    },
    {
      args: ["verifiedby", "set", "human:a"],
      description: "a setting in another case",
      message:
        "Unknown subcommand: verifiedby. Use verifiedBy, the setting's key as the config spells it.",
    },
    {
      args: ["colour"],
      description: "an unknown subcommand",
      message:
        "Unknown subcommand: colour. Use list, or a setting: bundles, displayNames, drafts, exclude, rules, signers, style, verifiedBy.",
    },
    {
      args: ["bundles", "add", "docs", "--actor", "human:a"],
      description: "--actor on another setting",
      message: "--actor and --none go with displayNames only, not bundles.",
    },
    {
      args: ["signers", "remove", "a", "--none"],
      description: "--none on another setting",
      message: "--actor and --none go with displayNames only, not signers.",
    },
    {
      args: ["bundles"],
      description: "a list with no verb",
      message: "Name what to do with bundles: add or remove.",
    },
    {
      args: ["exclude", "set", "x"],
      description: "a list with set",
      message: "Unknown subcommand: exclude set. Use add or remove.",
    },
    {
      args: ["bundles", "add"],
      description: "bundles add with no folder",
      message: "Pass one folder to bundles add.",
    },
    {
      args: ["exclude", "add", "a.md", "b.md"],
      description: "a glob the shell expanded",
      message:
        "Pass one glob to exclude add, in quotes, so the shell doesn't expand it.",
    },
    {
      args: ["style", "add", "block"],
      description: "a value with add",
      message: "Unknown subcommand: style add. Use set.",
    },
    {
      args: ["drafts", "set"],
      description: "set with no value",
      message: "Pass one value to drafts set.",
    },
    {
      args: ["verifiedBy", "set", "human:a", "human:b"],
      description: "set with two values",
      message: "Pass one value to verifiedBy set.",
    },
    {
      args: ["signers"],
      description: "signers with no verb",
      message: "Name what to do with signers: add or remove.",
    },
    {
      args: ["signers", "add", "jjloneman"],
      description: "signers add with no actor",
      message:
        "Pass a GitHub login and the actor it signs as to signers add, such as jjloneman human:jjloneman.",
    },
    {
      args: ["signers", "remove"],
      description: "signers remove with no login",
      message: "Pass one GitHub login to signers remove.",
    },
    {
      args: ["rules", "add", "tags-sorted"],
      description: "rules with add",
      message: "Unknown subcommand: rules add. Use set.",
    },
    {
      args: ["rules", "set", "tags-sorted"],
      description: "rules set with no level",
      message:
        "Pass a rule and its level to rules set, such as tags-sorted warn; the levels are off, warn, error.",
    },
    {
      args: ["rules", "set", "tags-count", "error", "5"],
      description: "rules set with options",
      message:
        "Pass a rule and its level to rules set, such as tags-sorted warn; the levels are off, warn, error.",
    },
    {
      args: ["rules", "set", "tags-sorted", "on"],
      description: "an unknown level",
      message:
        "Unknown level: on. Use off, warn, error; options are edited in the file.",
    },
    {
      args: ["displayNames"],
      description: "no verb",
      message: "Name what to do with displayNames: set or remove.",
    },
    {
      args: ["displayNames", "add", "A"],
      description: "an unknown verb",
      message: "Unknown subcommand: displayNames add. Use set or remove.",
    },
    {
      args: ["displayNames", "remove", "A"],
      description: "a name on remove",
      message:
        "okf config displayNames remove takes no name and no --none; pass --actor to name another actor.",
    },
    {
      args: ["displayNames", "remove", "--none"],
      description: "--none on remove",
      message:
        "okf config displayNames remove takes no name and no --none; pass --actor to name another actor.",
    },
    {
      args: ["displayNames", "set", "--none", "A"],
      description: "a name and --none",
      message: "Pass a name or --none, not both.",
    },
    {
      args: ["displayNames", "set"],
      description: "neither a name nor --none",
      message:
        "Name the display name, or pass --none for an actor shown by username only.",
    },
    {
      args: ["displayNames", "set", "Wolfgang", "Mozart"],
      description: "a name in two arguments",
      message:
        'Pass the name as one argument, in quotes, such as "Wolfgang Mozart".',
    },
    {
      args: ["displayNames", "set", "-Jo"],
      description: "a name that reads as a flag",
      message:
        "Unknown option '-J'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- \"-J\"",
    },
  ])("refuses $description", ({ args, message }) => {
    // Given/When/Then - a usage error
    const parsed = parseConfigArgs(args);

    expect(parsed.kind).toBe("invalid");
    expect(parsed.kind === "invalid" && parsed.message).toContain(message);
  });

  test("asks for help", () => {
    // Given/When/Then - help, even beside a bad flag
    expect(parseConfigArgs(["--bogus", "-h"])).toStrictEqual({ kind: "help" });
  });
});
