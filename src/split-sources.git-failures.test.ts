import { afterEach, describe, expect, test, vi } from "vitest";

import { useCheck } from "#test/check";
import { CITING } from "#test/source-history";

/** Which git call the current test fails, by its arguments and input. */
const FAILING = vi.hoisted(
  (): {
    /** What the call must match. @example /^HEAD:src\/a\.ts$/mu */
    pattern: RegExp | undefined;
  } => ({ pattern: undefined })
);

// Stands in for git FAILING partway through the split check, which no real
// test machine shows; every other call runs git for real.
vi.mock(import("node:child_process"), async (importOriginal) => {
  const original = await importOriginal();

  return {
    ...original,
    execFileSync: ((...args: Parameters<typeof original.execFileSync>) => {
      const input = args[2]?.input;
      const call = [
        (args[1] ?? []).join(" "),
        typeof input === "string" ? input : "",
      ].join("\n");

      if (FAILING.pattern?.test(call) === true) {
        throw new Error("git failed");
      }

      return original.execFileSync(...args);
    }) as typeof original.execFileSync,
  };
});

/** The current test's scratch repo, and `okf check` over it. */
const { check, data, errors, repo } = useCheck();

afterEach(() => {
  FAILING.pattern = undefined;
});

describe("markSplitSources", () => {
  test.each([
    { description: "a cited module", pattern: /^HEAD:src\/a\.ts$/mu },
    {
      description: "what changed since the re-stamp",
      pattern: /--find-renames=100% .* HEAD --$/mu,
    },
    { description: "a changed module", pattern: /^HEAD:src\/b\.ts$/mu },
    { description: "an imported module", pattern: /^HEAD:src\/x\.ts$/mu },
    {
      description: "the working tree",
      pattern: /--find-renames=100% .* [\da-f]{40} --$/mu,
    },
  ])("says why git couldn't read $description", ({ pattern }) => {
    // Given - a record, then the module it cites split
    const helper = "export const helper = 1;\n";
    const run = "export const run = (): number => helper + x;\n";
    const imported = 'import { x } from "./x.ts";\n';
    repo.write("src/x.ts", "export const x = 1;\n");
    repo.write("src/a.ts", `${imported}\n${helper}\n${run}`);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");

    repo.write(
      "src/a.ts",
      `import { helper } from "./b.ts";\n${imported}\n${run}`
    );

    repo.write("src/b.ts", helper);
    repo.commitAll("split a");

    // When - git fails partway through the check
    FAILING.pattern = pattern;
    check({ format: "json" });

    // Then - it says so once, and the module is noted as before
    expect(
      errors.filter((line) => line.includes(" were split: "))
    ).toStrictEqual([
      expect.stringMatching(/ of kb\/a\.md were split: .*git failed/u),
    ]);

    expect(data.join("\n")).toContain('"T007"');
    expect(data.join("\n")).not.toContain("a split moved");
  });
});
