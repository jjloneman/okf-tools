import { describe, expect, test } from "vitest";

import { parseStatusArgs, readStatusFormat } from "./status.ts";

/** The `okf status` options when no flag is passed. */
const STATUS_DEFAULTS = {
  bundles: [],
  by: undefined,
  filters: [],
  format: "text",
  recordPaths: [],
};

describe("parseStatusArgs", () => {
  test.each([
    { args: [], description: "no arguments", options: {} },
    {
      args: ["--bundle", "a", "--bundle", "b", "--by", "human:x"],
      description: "bundles and a signer",
      options: { bundles: ["a", "b"], by: "human:x" },
    },
    {
      args: ["--stale", "--renew", "--draft", "--changed"],
      description: "every filter, in any order",
      options: { filters: ["changed", "draft", "renew", "stale"] },
    },
    {
      args: ["--format", "json", "docs/a.md", "docs/b.md"],
      description: "--format json with record paths",
      options: { format: "json", recordPaths: ["docs/a.md", "docs/b.md"] },
    },
    {
      args: ["--format", "text"],
      description: "--format text",
      options: { format: "text" },
    },
  ])("reads $description", ({ args, options }) => {
    // When - parsing the arguments
    const parsed = parseStatusArgs(args);

    // Then - the options, with every other flag at its default
    expect(parsed).toStrictEqual({
      kind: "options",
      options: { ...STATUS_DEFAULTS, ...options },
    });
  });

  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "--draft"], description: "-h alongside other flags" },
    {
      args: ["--help", "--yes"],
      description: "--help beside a flag status doesn't take",
    },
  ])("asks for help with $description", ({ args }) => {
    // When/Then - help, whatever else was passed
    expect(parseStatusArgs(args)).toStrictEqual({ kind: "help" });
  });

  test.each([
    {
      args: ["--yes"],
      description: "a verify flag",
      message: expect.stringContaining("--yes") as unknown,
    },
    {
      args: ["--format"],
      description: "--format with no value",
      message: expect.stringContaining("--format") as unknown,
    },
    {
      args: ["--format", "yaml"],
      description: "a format it doesn't print",
      message: '--format takes json or text, not "yaml".',
    },
    {
      args: ["--bundle", ""],
      description: "an empty --bundle",
      message: "--bundle needs a directory, not an empty string.",
    },
  ])("rejects $description", ({ args, message }) => {
    // When/Then - a usage error saying why
    expect(parseStatusArgs(args)).toStrictEqual({ kind: "invalid", message });
  });
});

describe("readStatusFormat", () => {
  test.each([
    { description: "no --format", format: undefined, value: "text" },
    { description: "json", format: "json", value: "json" },
    { description: "text", format: "text", value: "text" },
  ])("reads $description", ({ format, value }) => {
    // When/Then - the format, text by default
    expect(readStatusFormat(format)).toStrictEqual({ isOk: true, value });
  });

  test("refuses a format it doesn't print, naming the ones it does", () => {
    // When/Then - the reason, with every format it takes
    expect(readStatusFormat("yaml")).toStrictEqual({
      isOk: false,
      reason: '--format takes json or text, not "yaml".',
    });
  });
});
