import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";

import { useOutput } from "#test/output";
import { unwrap, useTestRepo } from "#test/repo";

import type { InitOptions } from "./options/init.ts";
import type { Outcome } from "./outcome.ts";
import type { ReleaseStamp } from "./release-stamp.ts";

import { planConfig, readSchemaState } from "./init-config.ts";
import { createOutput } from "./output.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo('{ "okf": { "bundles": ["kb"] } }\n');

/** The lines a plan prints, emptied before each test, and their output. */
const { errors, infos, output } = useOutput();

/** `okf init`'s flags with nothing passed. */
const OPTIONS: InitOptions = {
  bundles: [],
  by: undefined,
  gitConfig: "skip",
  isCheck: false,
  listFormat: undefined,
  shouldWriteClaudeHook: false,
  shouldWriteCopilot: false,
  shouldWriteDashboard: false,
  shouldWriteWorkflows: false,
  signOffEnvironment: undefined,
  skippedParts: [],
};

describe("planConfig", () => {
  test("names each bundle with no root index.md, and how to add one", () => {
    // Given - a bundle with a root index, and one with only a nested one
    repo.write("kb/index.md", "# KB\n");
    repo.write("refs/sub/index.md", "# Refs\n");

    // When - planning with both
    const planned = planConfig({
      cwd: repo.root,
      options: { ...OPTIONS, bundles: ["kb", "refs"], by: "human:someone" },
      output,
      repoRoot: repo.root,
    });

    // Then - planned as usual, with a line for the second alone
    expect(planned).toMatchObject({ isOk: true });
    expect(errors).toStrictEqual([]);

    expect(infos).toStrictEqual([
      'refs has no root index.md, which OKF asks each bundle to have (§8.1). Create refs/index.md with okf_version: "0.3" in its frontmatter, then run okf index to list the records in it.',
    ]);
  });

  test("names a bundle whose root index.md okf check doesn't read", () => {
    // Given - an index git ignores, and one `okf.exclude` leaves out
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["kb", "refs"], "exclude": ["refs/index.md"] } }\n'
    );

    repo.write(".gitignore", "kb/index.md\n");
    repo.write("kb/index.md", "# KB\n");
    repo.write("refs/index.md", "# Refs\n");

    // When - planning
    planConfig({
      cwd: repo.root,
      options: { ...OPTIONS, by: "human:someone" },
      output,
      repoRoot: repo.root,
    });

    // Then - a line for each, as okf check warns of each (W125)
    expect(infos).toStrictEqual([
      expect.stringMatching(/^kb has no root index\.md/u),
      expect.stringMatching(/^refs has no root index\.md/u),
    ]);
  });

  test("names no bundle when git can't list the files", () => {
    // Given - a bundle with no root index, and a git index that can't be read
    repo.write("kb/a.md", "# A\n");
    repo.write(".git/index", "not an index");

    // When - planning
    const planned = planConfig({
      cwd: repo.root,
      options: { ...OPTIONS, by: "human:someone" },
      output,
      repoRoot: repo.root,
    });

    // Then - planned as usual, with no line
    expect(planned).toMatchObject({ isOk: true });
    expect(infos).toStrictEqual([]);
  });

  test("keeps a config that needs no change", () => {
    // Given - a bundle folder the config names
    repo.write("kb/index.md", "# KB\n");

    // When - planning with no flags
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: OPTIONS,
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    );

    // Then - the bundle, and nothing to write
    expect(planned).toStrictEqual({
      bundleDirs: ["kb"],
      filePath: "package.json",
      isNew: false,
      text: undefined,
    });
  });

  test("writes the bundles and the signer the flags give", () => {
    // Given - a second bundle folder
    repo.write("kb/index.md", "# KB\n");
    repo.write("refs/index.md", "# Refs\n");

    // When - planning with --bundle and --by
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: { ...OPTIONS, bundles: ["refs"], by: "human:someone" },
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    );

    // Then - both in the new text
    expect(planned.bundleDirs).toStrictEqual(["refs"]);

    expect(JSON.parse(planned.text ?? "{}")).toMatchObject({
      okf: { bundles: ["refs"], verifiedBy: "human:someone" },
    });
  });

  test("replaces the skipped parts with the flag's, keeping the rest", () => {
    // Given - a config that skips the skills, between two other keys
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["kb"], "skip": ["skills"], "style": "block" } }\n'
    );

    repo.write("kb/index.md", "# Index\n");

    // When - planning it with another part skipped
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: { ...OPTIONS, skippedParts: ["agent-block"] },
        output,
        repoRoot: repo.root,
      })
    );

    // Then - the list is the flag's, in its place
    expect(planned.text).toBe(
      '{ "okf": {"bundles":["kb"],"skip":["agent-block"],"style":"block"} }\n'
    );
  });

  test("sets --by inside a multi-line okf, keeping a one-line rule", () => {
    // Given - a config whose rules sit on one line
    const before =
      '{\n  "okf": {\n    "bundles": ["kb"],\n    "rules": { "tags-count": ["error", { "max": 10 }] },\n    "verifiedBy": "human:a"\n  }\n}\n';

    repo.write("package.json", before);
    repo.write("kb/index.md", "# Index\n");

    // When - planning it with another signer
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: { ...OPTIONS, by: "human:b" },
        output,
        repoRoot: repo.root,
      })
    );

    // Then - only verifiedBy changed
    expect(planned.text).toBe(before.replace('"human:a"', '"human:b"'));
  });

  test("writes the signer composed, however --by types its accent", () => {
    // Given - a bundle folder
    repo.write("kb/index.md", "# KB\n");

    // When - planning with a --by whose accent is decomposed
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: {
          ...OPTIONS,
          by: `human:Jose${String.fromCodePoint(0x3_01)}`,
        },
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    );

    // Then - one character for the accent
    expect(JSON.parse(planned.text ?? "{}")).toMatchObject({
      okf: { verifiedBy: "human:Jos\u00e9" },
    });
  });

  test.each([
    {
      description: "the release's schema, by its minor version",
      expected: [
        "{",
        '  "$schema": "https://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@0.9/schema.json",',
        '  "bundles": [',
        '    "kb"',
        "  ],",
        '  "verifiedBy": "human:jj"',
        "}",
        "",
      ].join("\n"),
      stamp: {
        isOk: true as const,
        value: { commit: "a".repeat(40), version: "0.9.3" },
      },
    },
    {
      description: "no schema, from a build that isn't a release",
      expected: [
        "{",
        '  "bundles": [',
        '    "kb"',
        "  ],",
        '  "verifiedBy": "human:jj"',
        "}",
        "",
      ].join("\n"),
      stamp: { isOk: false as const, reason: "no stamp" },
    },
    {
      description: "no schema, from a prerelease, whose URL wouldn't resolve",
      expected: [
        "{",
        '  "bundles": [',
        '    "kb"',
        "  ],",
        '  "verifiedBy": "human:jj"',
        "}",
        "",
      ].join("\n"),
      stamp: {
        isOk: true as const,
        value: { commit: "a".repeat(40), version: "1.0.0-rc.1" },
      },
    },
  ])(
    "starts okf.config.json in a repo with no package.json, naming $description",
    ({ expected, stamp }) => {
      // Given - no package.json
      rmSync(path.join(repo.root, "package.json"));
      repo.write("kb/index.md", "# KB\n");

      // When - planning a bundle and a signer
      const planned = planConfig({
        cwd: repo.root,
        options: { ...OPTIONS, bundles: ["kb"], by: "human:jj" },
        output: createOutput("okf"),
        readStamp: () => stamp,
        repoRoot: repo.root,
      });

      // Then - a new okf.config.json
      expect(planned).toStrictEqual({
        isOk: true,
        value: {
          bundleDirs: ["kb"],
          filePath: "okf.config.json",
          isNew: true,
          text: expected,
        },
      });
    }
  );

  test("edits okf.config.json in place, keeping its comments", () => {
    // Given - a commented okf.config.json, and no okf key in package.json
    repo.write("kb/index.md", "# KB\n");
    repo.write("package.json", '{ "name": "kb" }\n');

    repo.write(
      "okf.config.json",
      [
        "{",
        '  "$schema": "https://example.com/schema.json",',
        "  // The decisions.",
        '  "bundles": ["kb"],',
        "}",
        "",
      ].join("\n")
    );

    // When - planning a signer
    const planned = unwrap(
      planConfig({
        cwd: repo.root,
        options: { ...OPTIONS, by: "human:jj" },
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    );

    // Then - the signer added after the last setting, the rest kept
    expect(planned).toStrictEqual({
      bundleDirs: ["kb"],
      filePath: "okf.config.json",
      isNew: false,
      text: [
        "{",
        '  "$schema": "https://example.com/schema.json",',
        "  // The decisions.",
        '  "bundles": ["kb"],',
        '  "verifiedBy": "human:jj",',
        "}",
        "",
      ].join("\n"),
    });
  });

  test("names verifiedBy as okf.config.json spells it when it's unset", () => {
    // Given - an okf.config.json with a bundle and no signer
    repo.write("kb/index.md", "# KB\n");
    repo.write("package.json", '{ "name": "kb" }\n');
    repo.write("okf.config.json", '{ "bundles": ["kb"] }\n');

    // When - planning with no flags
    planConfig({
      cwd: repo.root,
      options: OPTIONS,
      output,
      repoRoot: repo.root,
    });

    // Then - the setting, in the config file
    expect(infos).toContainEqual(
      expect.stringMatching(/^`verifiedBy` in okf\.config\.json isn't set/u)
    );
  });

  test.each([
    {
      description: "settings in both files",
      files: {
        "okf.config.json": '{ "bundles": ["kb"] }\n',
        "package.json": '{ "okf": { "bundles": ["kb"] } }\n',
      },
      reason:
        "Both okf.config.json and the `okf` key of package.json hold okf settings; keep one.",
    },
    {
      description: "a package.json that isn't an object",
      files: { "package.json": "[]\n" },
      reason: "package.json must hold a JSON object.",
    },
    {
      description: "an okf.config.json that's a folder",
      files: { "okf.config.json/x": "" },
      reason: "okf.config.json isn't a file.",
    },
  ])("refuses $description", ({ files, reason }) => {
    // Given - the files
    repo.write("kb/index.md", "# KB\n");
    for (const [filePath, text] of Object.entries(files)) {
      repo.write(filePath, text);
    }

    // When/Then - why
    expect(
      planConfig({
        cwd: repo.root,
        options: { ...OPTIONS, bundles: ["kb"], by: "human:jj" },
        output: createOutput("okf"),
        repoRoot: repo.root,
      })
    ).toStrictEqual({ isOk: false, reason });
  });

  test("refuses a package.json linked from outside the repo", () => {
    // Given - package.json a link to a file outside
    const outside = path.join(mkdtempSync(path.join(tmpdir(), "okf-")), "p");

    writeFileSync(outside, "{}\n");
    rmSync(path.join(repo.root, "package.json"));
    symlinkSync(outside, path.join(repo.root, "package.json"));

    // When - planning
    const planned = planConfig({
      cwd: repo.root,
      options: OPTIONS,
      output: createOutput("okf"),
      repoRoot: repo.root,
    });

    // Then - refused, with nothing written through the link
    expect(planned.isOk).toBe(false);
    expect(readFileSync(outside, "utf8")).toBe("{}\n");

    rmSync(path.dirname(outside), { force: true, recursive: true });
  });

  test("names a key that isn't a setting when it finds no bundles", () => {
    // Given - a misspelled bundles, so no bundle is configured
    repo.write("package.json", '{ "okf": { "bundels": ["kb"] } }\n');

    // When - planning with no flags
    const planned = planConfig({
      cwd: repo.root,
      options: OPTIONS,
      output: createOutput("okf"),
      repoRoot: repo.root,
    });

    // Then - refused, naming the key after how to set the bundles
    expect(planned).toStrictEqual({
      isOk: false,
      reason: `No bundles: pass --bundle <dir>, or set \`okf.bundles\` in ${path.join(repo.root, "package.json")}. "bundels" in the \`okf\` key isn't an okf setting, so okf-tools ignores it.`,
    });
  });
});

describe("readSchemaState", () => {
  test.each([
    { description: "text that isn't JSON", text: "{" },
    { description: "a list", text: "[]\n" },
  ])("judges nothing in $description", ({ text }) => {
    // Given - a file okf init would have refused before
    const readStamp = vi.fn<() => Outcome<ReleaseStamp>>();

    // When - reading its schema's state
    const state = readSchemaState({
      files: {
        configFile: { kind: "text", text },
        packageJson: { kind: "absent" },
      },
      readStamp,
    });

    // Then - none, without reading the stamp
    expect(state).toBeUndefined();
    expect(readStamp).not.toHaveBeenCalled();
  });

  test("gives both URLs and release lines for one that's behind", () => {
    // Given - an earlier release's schema
    const held =
      "https://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@0.8/schema.json";

    // When - reading its state under a later release
    const state = readSchemaState({
      files: {
        configFile: { kind: "text", text: JSON.stringify({ $schema: held }) },
        packageJson: { kind: "absent" },
      },
      readStamp: () => ({
        isOk: true,
        value: { commit: "a".repeat(40), version: "0.9.3" },
      }),
    });

    // Then - the URL a new file would name, as describeSchemaUrl writes it
    expect(state).toStrictEqual({
      heldLine: "0.8",
      order: "behind",
      running:
        "https://cdn.jsdelivr.net/npm/@jjloneman/okf-tools@0.9/schema.json",
      runningLine: "0.9",
    });
  });
});
