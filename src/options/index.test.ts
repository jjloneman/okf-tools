import { describe, expect, test } from "vitest";

import { parseCommand } from "./index.ts";

describe("parseCommand", () => {
  test.each([
    {
      args: ["verify", "--yes", "--changed"],
      description: "verify, with the arguments after it",
      expected: { args: ["--yes", "--changed"], kind: "verify" },
    },
    {
      args: ["diff", "docs/decisions/a.md"],
      description: "diff, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "diff" },
    },
    {
      args: ["init", "--check"],
      description: "init, with the arguments after it",
      expected: { args: ["--check"], kind: "init" },
    },
    {
      args: ["new", "docs/decisions/a.md"],
      description: "new, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "new" },
    },
    {
      args: ["touch", "docs/decisions/a.md"],
      description: "touch, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "touch" },
    },
    {
      args: ["deprecate", "docs/decisions/a.md"],
      description: "deprecate, with the arguments after it",
      expected: { args: ["docs/decisions/a.md"], kind: "deprecate" },
    },
    {
      args: ["--help"],
      description: "--help",
      expected: { kind: "help" },
    },
    {
      args: ["-h", "verify"],
      description: "-h before a command",
      expected: { kind: "help" },
    },
    {
      args: [],
      description: "no command",
      expected: { kind: "invalid", message: "Name a command." },
    },
    {
      args: ["sign"],
      description: "an unknown command",
      expected: { kind: "invalid", message: "Unknown command: sign." },
    },
    {
      args: ["--yes", "verify"],
      description: "a flag before the command",
      expected: {
        kind: "invalid",
        message:
          "--yes isn't a command; options follow the command, as in okf <command> --yes.",
      },
    },
    {
      args: ["status", "--draft"],
      description: "status, with the arguments after it",
      expected: { args: ["--draft"], kind: "status" },
    },
    {
      args: ["guide"],
      description: "guide, with no arguments",
      expected: { args: [], kind: "guide" },
    },
    {
      args: ["index", "--check"],
      description: "index, with the arguments after it",
      expected: { args: ["--check"], kind: "index" },
    },
    {
      args: ["check", "--strict"],
      description: "check, with the arguments after it",
      expected: { args: ["--strict"], kind: "check" },
    },
    {
      args: ["tags", "--format", "json"],
      description: "tags, with the arguments after it",
      expected: { args: ["--format", "json"], kind: "tags" },
    },
    {
      args: ["migrate", "--write"],
      description: "migrate, with the arguments after it",
      expected: { args: ["--write"], kind: "migrate" },
    },
    {
      args: ["migrate-names", "--write"],
      description: "migrate-names, with the arguments after it",
      expected: { args: ["--write"], kind: "migrate-names" },
    },
    {
      args: ["--version"],
      description: "--version",
      expected: { kind: "version" },
    },
  ])("reads $description", ({ args, expected }) => {
    // Given/When/Then - the command and its arguments, or why there's none
    expect(parseCommand(args)).toStrictEqual(expected);
  });
});
