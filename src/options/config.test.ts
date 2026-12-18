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
      args: ["bundles"],
      description: "a setting it can't edit yet",
      message:
        "okf config can't edit bundles yet; edit it in the okf config by hand, and run okf config list to check it.",
    },
    {
      args: ["colour"],
      description: "an unknown subcommand",
      message: "Unknown subcommand: colour. Use list or displayNames.",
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
