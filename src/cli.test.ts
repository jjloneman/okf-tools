import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";
import { draftRecord, record } from "#test/repo";

import { run } from "./cli.ts";
import { EXIT_CODES } from "./exit-codes.ts";
import { formatVersion } from "./version.ts";

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo } = useCli();

describe("run with no program named", () => {
  test("runs as okf-verify", async () => {
    // When - calling run as a library caller from before okf existed
    const code = await run({
      args: ["--help"],
      cwd: repo.root,
      isInteractive: false,
    });

    // Then - the verify command's usage, under okf-verify's name
    expect(code).toBe(0);
    expect(infos.join("\n")).toContain(
      "[okf-verify] usage: okf-verify [options]"
    );
  });
});

describe("run as okf, before a command runs", () => {
  test.each([
    { args: ["--help"], description: "--help" },
    { args: ["-h", "verify"], description: "-h before a command" },
  ])("prints okf's usage for $description", async ({ args }) => {
    // When - asking okf for help
    const code = await run({
      args,
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });

    // Then - the command list on stdout, under okf's prefix
    expect(code).toBe(0);
    expect(infos.join("\n")).toContain("[okf] usage: okf <command> [options]");
    expect(infos.join("\n")).toContain("[okf]   verify  ");
    expect(errors).toEqual([]);
  });

  test.each([
    { args: [], description: "no command", expected: "[okf] Name a command." },
    {
      args: ["sign", "--yes"],
      description: "an unknown command",
      expected: "[okf] Unknown command: sign.",
    },
    {
      args: ["--yes", "verify"],
      description: "a flag before the command",
      expected:
        "[okf] --yes isn't a command; options follow the command, as in okf <command> --yes.",
    },
  ])("fails with okf's usage on $description", async ({ args, expected }) => {
    // When - running okf so
    const code = await run({
      args,
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });

    // Then - why, then the command list, on stderr
    expect(code).toBe(1);
    expect(errors[0]?.split("\n")[0]).toBe(expected);
    expect(errors.join("\n")).toContain("[okf] usage: okf <command> [options]");
    expect(infos).toEqual([]);
  });

  test("okf verify --help prints the verify command's usage", async () => {
    // When - asking the verify command for help
    const code = await run({
      args: ["verify", "--help"],
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });

    // Then - its own usage, not okf's
    expect(code).toBe(0);
    expect(infos.join("\n")).toContain("[okf] usage: okf verify [options]");
    expect(infos.join("\n")).not.toContain("okf <command>");
  });
});

describe.each([
  {
    command: "index",
    expected: "[okf] Updated docs/decisions/index.md.",
    usage: "[okf] usage: okf index [options]",
  },
  {
    command: "tags",
    expected: "[okf] cli (1)",
    usage: "[okf] usage: okf tags [options]",
  },
])("run as okf $command", ({ command, expected, usage }) => {
  /** Run the command from the repo root, or another directory. */
  function runCommand(args: string[], cwd = repo.root): Promise<number> {
    return run({
      args: [command, ...args],
      cwd,
      isInteractive: false,
      program: "okf",
    });
  }

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runCommand(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain(usage);
    expect(errors).toStrictEqual([]);
  });

  test("prints why and its usage for a usage error", async () => {
    // When - passing a verify flag
    const code = await runCommand(["--yes"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(/--yes[\s\S]*usage: okf /u);
  });

  test("runs over the configured bundles", async () => {
    // Given - a record with a tag, and an index that doesn't list it
    repo.write(
      "docs/decisions/a.md",
      record(["type: Decision", "title: A", "tags: [cli]"])
    );
    repo.write("docs/decisions/index.md", "# Decisions\n");
    mkdirSync(path.join(repo.root, "docs/references"));

    // When - running it from a folder in the repo
    const code = await runCommand([], path.join(repo.root, "docs"));

    // Then - it ran, writing as `okf`
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toStrictEqual([expected]);
  });

  test("runs over the bundles named with --bundle, without a signer", async () => {
    // Given - a config naming no bundles and no signer
    repo.write("package.json", "{}\n");
    repo.write(
      "notes/a.md",
      record(["type: Decision", "title: A", "tags: [cli]"])
    );
    repo.write("notes/index.md", "# Notes\n");

    // When - naming the bundle
    const code = await runCommand(["--bundle", "notes"]);

    // Then - it ran
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toStrictEqual([expected.replace("docs/decisions", "notes")]);
  });

  test.each([
    {
      description: "no bundles are configured",
      message: "package.json",
      setUp: (): void => {
        repo.write("package.json", "{}\n");
      },
    },
    {
      description: "a bundle doesn't exist",
      message: "No bundle directory at",
      setUp: (): void => {
        repo.write(
          "package.json",
          JSON.stringify({ okf: { bundles: ["docs/missing"] } })
        );
      },
    },
    {
      description: "the config isn't valid JSON",
      message: "package.json",
      setUp: (): void => {
        repo.write("package.json", "{");
      },
    },
  ])("fails when $description", async ({ message, setUp }) => {
    // Given - a repo it can't resolve bundles in
    setUp();

    // When - running it
    const code = await runCommand([]);

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain(message);
    expect(infos).toStrictEqual([]);
  });

  test("fails outside a git repo", async () => {
    // Given - a folder in no repo
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "okf-out-")));

    try {
      // When - running it there
      const code = await runCommand([], outside);

      // Then - why, and exit 1
      expect(code).toBe(EXIT_CODES.failure);
      expect(errors).toHaveLength(1);
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });

  test("reports an unexpected error instead of throwing", async () => {
    // Given - a package.json that's a folder, so reading it throws
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - running it
    const code = await runCommand([]);

    // Then - the error, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("EISDIR");
  });
});

describe("run as okf --version", () => {
  test("prints the installed version, unprefixed, outside any repo", async () => {
    // When - asking for the version from a folder that doesn't exist
    const code = await run({
      args: ["--version"],
      cwd: "/nonexistent/okf-version",
      isInteractive: false,
      program: "okf",
    });

    // Then - the version line alone
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos).toStrictEqual([formatVersion()]);
    expect(errors).toStrictEqual([]);
  });
});

describe.each([
  {
    args: [
      "docs/decisions/a.md",
      "--type",
      "Decision",
      "--by",
      "claude-code/2.2.0",
    ],
    command: "new",
    expected: /^\[okf\] Wrote docs\/decisions\/a\.md as a draft\. /u,
    setUp: (): void => {
      mkdirSync(path.join(repo.root, "docs/decisions"), { recursive: true });
    },
    usage: "[okf] usage: okf new <record> --type <type> --by <producer>",
  },
  {
    args: ["docs/decisions/a.md", "--by", "claude-code/2.2.0"],
    command: "deprecate",
    expected: /^\[okf\] Deprecated docs\/decisions\/a\.md\.$/u,
    setUp: (): void => {
      repo.write("docs/decisions/a.md", draftRecord("A"));
    },
    usage: "[okf] usage: okf deprecate <record>... --by <producer>",
  },
  {
    args: ["docs/decisions/a.md", "--by", "claude-code/2.2.0"],
    command: "touch",
    expected: /^\[okf\] Re-stamped docs\/decisions\/a\.md at /u,
    setUp: (): void => {
      repo.write("docs/decisions/a.md", draftRecord("A"));
    },
    usage: "[okf] usage: okf touch <record>... --by <producer>",
  },
])("run as okf $command", ({ args, command, expected, setUp, usage }) => {
  /** Run the command from the repo root. */
  function runCommand(commandArgs: string[]): Promise<number> {
    return run({
      args: [command, ...commandArgs],
      cwd: repo.root,
      isInteractive: false,
      program: "okf",
    });
  }

  test("prints its usage for --help", async () => {
    // When - asking for help
    const code = await runCommand(["--help"]);

    // Then - its own usage on stdout
    expect(code).toBe(EXIT_CODES.ok);
    expect(infos.join("\n")).toContain(usage);
    expect(errors).toStrictEqual([]);
  });

  test("prints why and its usage for a usage error", async () => {
    // When - passing a verify flag
    const code = await runCommand([...args, "--yes"]);

    // Then - a usage error, with the usage
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toMatch(/--yes[\s\S]*usage: okf /u);
  });

  test("runs over the configured bundles", async () => {
    // Given - a bundle for it to write in
    setUp();
    mkdirSync(path.join(repo.root, "docs/references"));

    // When - running it
    const code = await runCommand(args);

    // Then - it ran, writing as `okf`
    expect(code).toBe(EXIT_CODES.ok);
    expect(errors).toStrictEqual([]);
    expect(infos).toStrictEqual([expect.stringMatching(expected)]);
  });

  test("fails when no bundles are configured", async () => {
    // Given - a config naming no bundles
    setUp();
    repo.write("package.json", "{}\n");

    // When - running it
    const code = await runCommand(args);

    // Then - why, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("package.json");
    expect(infos).toStrictEqual([]);
  });

  test("reports an unexpected error instead of throwing", async () => {
    // Given - a package.json that's a folder, so reading it throws
    rmSync(path.join(repo.root, "package.json"));
    mkdirSync(path.join(repo.root, "package.json"));

    // When - running it
    const code = await runCommand(args);

    // Then - the error, and exit 1
    expect(code).toBe(EXIT_CODES.failure);
    expect(errors.join("\n")).toContain("EISDIR");
  });
});
