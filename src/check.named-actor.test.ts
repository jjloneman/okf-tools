/*
 * How `okf check`, `okf diff` and `okf verify` pair a sign-off across the
 * move `okf migrate-names` makes, from `by: "<actor> (<name>)"` to the plain
 * actor beside `x-okf-display-name`.
 *
 * - The move signs nothing off again: a record whose cited file changed
 *   after its sign-off keeps `T007`, an edit after the move fails `T006`,
 *   and `okf diff` still diffs from the real sign-off.
 */

import { describe, expect, test } from "vitest";

import { useCli } from "#test/cli";

import { EXIT_CODES } from "./exit-codes.ts";
import { loadCandidates } from "./repo.ts";
import { findUncommittedSignOffs } from "./uncommitted-sign-offs.ts";

/** The signer, plain. */
const ACTOR = "human:ana-lima";

/** The time the real sign-off holds. */
const AT = "2026-12-02T10:00:00Z";

/** The signer, in the old form. */
const NAMED = `${ACTOR} (Ana Lima)`;

/** The current test's scratch repo, and the lines each run prints. */
const { errors, infos, repo, runOkf } = useCli(
  JSON.stringify({ okf: { bundles: ["kb"], verifiedBy: NAMED } })
);

/** Run `okf check --strict`, keeping only the lines that name a rule. */
async function checkRules(): Promise<{
  /** Its exit code. @example 0 */
  code: number;

  /** Each line's path and rule, such as `kb/a.md T007`. @example [] */
  rules: string[];
}> {
  infos.length = 0;
  errors.length = 0;

  const code = await runOkf({ args: ["check", "--strict"] });
  const rules = infos.flatMap((line) => {
    const match = /^\[okf\] (?<file>\S+):\d+: \w+ (?<rule>\w\d+) /u.exec(line);

    return match?.groups === undefined
      ? []
      : [`${match.groups.file} ${match.groups.rule}`];
  });

  return { code, rules };
}

/** A record citing `src/x.ts`, signed off by the given `by` at `AT`. */
function citingRecord(params: {
  /** Its body, after its title. @example "Body text." */
  body?: string;

  /** Its sign-off's `by`. @example "human:ana-lima (Ana Lima)" */
  by: string;

  /** Its title. @example "A" */
  title: string;
}): string {
  const { body = "Body text.[^x]", by, title } = params;

  return [
    "---",
    "type: Decision",
    `title: "${title}"`,
    `description: "The record ${title}."`,
    "sources:",
    "  - id: x",
    "    resource: ../src/x.ts",
    "    title: src/x.ts",
    "status: stable",
    'generated: { by: "claude-code/model", at: "2026-12-01T10:00:00Z" }',
    "verified:",
    `  - { by: "${by}", at: "${AT}" }`,
    "---",
    "",
    `# ${title}`,
    "",
    body,
    "",
    "[^x]: Said by x.",
    "",
  ].join("\n");
}

/**
 * Commit a bundle of two records signed off in the old form, then a change
 * to the file they cite, on a `feature` branch.
 */
function commitSignedBundle(): void {
  repo.write(
    "kb/index.md",
    [
      "---",
      'okf_version: "0.3"',
      'title: "KB"',
      'description: "A bundle."',
      "---",
      "",
      "# KB",
      "",
      "- [A](a.md) - The record A.",
      "- [B](b.md) - The record B.",
      "",
    ].join("\n")
  );

  repo.write("kb/a.md", citingRecord({ by: NAMED, title: "A" }));
  repo.write("kb/b.md", citingRecord({ by: NAMED, title: "B" }));
  repo.write("src/x.ts", "export const x = 1;\n");
  repo.commitAll("add the records");
  repo.git("switch", "--quiet", "-c", "feature");
  repo.write("src/x.ts", "export const x = 2;\n");
  repo.commitAll("change x");
}

describe("okf migrate-names and the trust rules", () => {
  test("keeps T007, drops W103, and fails T006 on a later edit", async () => {
    // Given - records signed off in the old form, their source since changed
    commitSignedBundle();

    // When - checking before the move
    const before = await checkRules();

    // Then - the source change and the old form, on each record
    expect(before.rules).toStrictEqual([
      "kb/a.md T007",
      "kb/a.md W103",
      "kb/b.md T007",
      "kb/b.md W103",
    ]);

    // When - moving the names, committed, then checking
    expect(await runOkf({ args: ["migrate-names", "--write"] })).toBe(
      EXIT_CODES.ok
    );

    repo.commitAll("move names");

    const after = await checkRules();

    // Then - the source change still noted, the old form gone
    expect(after.rules).toStrictEqual(["kb/a.md T007", "kb/b.md T007"]);

    // When - editing a record's body afterward, committed, then checking
    repo.write(
      "kb/a.md",
      repo.read("kb/a.md").replace("Body text.", "New text.")
    );

    repo.commitAll("edit a");

    const edited = await checkRules();

    // Then - the edit fails, since the moved sign-off is the old one
    expect(edited.code).toBe(EXIT_CODES.failure);
    expect(edited.rules).toContain("kb/a.md T006");
  });

  test("diffs from the real sign-off, not the move", async () => {
    // Given - a body edit committed, then the move committed after it
    commitSignedBundle();

    repo.write(
      "kb/a.md",
      repo.read("kb/a.md").replace("Body text.", "New text.")
    );

    repo.commitAll("edit a");
    await runOkf({ args: ["migrate-names", "--write"] });
    repo.commitAll("move names");
    infos.length = 0;

    // When - diffing the record from its sign-off
    const code = await runOkf({ args: ["diff", "kb/a.md"] });

    // Then - the edit made before the move, so from the real sign-off
    expect(code).toBe(EXIT_CODES.ok);

    const printed = infos.join("\n");

    expect(printed).toContain("-Body text.[^x]");
    expect(printed).toContain("+New text.[^x]");
    expect(printed).toContain(`+  - { by: "${ACTOR}", at: "${AT}"`);
  });

  test("reads an uncommitted move as no new sign-off", () => {
    // Given - the move written, not committed, with verifiedBy plain
    commitSignedBundle();

    repo.write(
      "kb/a.md",
      repo
        .read("kb/a.md")
        .replace(
          `{ by: "${NAMED}", at: "${AT}" }`,
          `{ by: "${ACTOR}", at: "${AT}", x-okf-display-name: "Ana Lima" }`
        )
    );

    const loaded = loadCandidates({
      bundleDirs: ["kb"],
      excludeGlobs: [],
      repoRoot: repo.root,
      verifiedBy: ACTOR,
    });

    if (!loaded.isOk) {
      throw new Error(loaded.reason);
    }

    // When - finding the sign-offs HEAD doesn't hold
    const found = findUncommittedSignOffs({
      candidates: loaded.value.candidates,
      context: { repoRoot: repo.root, verifiedBy: ACTOR },
    });

    // Then - none
    expect(found).toStrictEqual({
      isOk: true,
      value: { paths: new Set(), signOffOnlyPaths: new Set() },
    });
  });

  test.each([
    {
      by: ACTOR,
      description: "the same signer, plain",
      expected: ["kb/a.md W103", "kb/b.md T007", "kb/b.md W103"],
    },
    {
      by: "human:bo",
      description: "another signer",
      expected: [
        "kb/a.md T006",
        "kb/a.md W103",
        "kb/b.md T007",
        "kb/b.md W103",
      ],
    },
  ])(
    "reads an old-form sign-off then one by $description",
    async ({ by, expected }) => {
      // Given - a record signed off in the old form on main, then edited on
      // a branch and signed off again, without re-stamping generated
      commitSignedBundle();

      repo.write(
        "kb/a.md",
        repo
          .read("kb/a.md")
          .replace("Body text.", "New text.")
          .replace(
            `  - { by: "${NAMED}", at: "${AT}" }`,
            `  - { by: "${NAMED}", at: "${AT}" }\n  - { by: "${by}", at: "2026-12-03T10:00:00Z" }`
          )
      );

      repo.commitAll("edit a");

      // When - checking
      const { rules } = await checkRules();

      // Then - T006 only when the later sign-off is someone else's, since
      // the same signer's plain one outranks their old-form one
      expect(rules).toStrictEqual(expected);
    }
  );
});
