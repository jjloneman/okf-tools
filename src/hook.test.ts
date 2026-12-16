import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { ROOT_INDEX } from "#test/records";
import { DISK_SPELLING, draftRecord, record, useTestRepo } from "#test/repo";

import type { Outcome } from "./outcome.ts";

import { readEditedPath, runHook } from "./hook.ts";
import { HOOK_EVENT } from "./init-hook.ts";
import { createOutput } from "./output.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo('{ "okf": { "bundles": ["kb"] } }\n');

/** A run's answer, parsed, or why it failed. */
type Answer = Outcome<unknown>;

/** Where a run's context prints, which the hook itself never calls. */
const OUTPUT = createOutput("okf");

/** The JSON Claude Code sends a hook after a `Write` of a file. */
function hookInput(filePath: string): string {
  return JSON.stringify({
    hook_event_name: HOOK_EVENT,
    tool_input: { content: "x", file_path: filePath },
    tool_name: "Write",
  });
}

/** Run the hook on a file in the scratch repo. */
function runOn(filePath: string): Answer {
  return runWith(hookInput(path.join(repo.root, filePath)));
}

/** Run the hook on the given input, parsing the answer it gives. */
function runWith(
  input: string,
  project: {
    /** The project the hook runs for, if known. @example "/repo" */
    projectDir: string | undefined;
  } = { projectDir: repo.root }
): Answer {
  const answer = runHook({ input, output: OUTPUT, ...project });

  if (!answer.isOk) {
    return answer;
  }

  return {
    isOk: true,
    value: answer.value === undefined ? undefined : JSON.parse(answer.value),
  };
}

/** The answer that shows the agent context matching `context`. */
function showing(context: unknown): Answer {
  return {
    isOk: true,
    value: {
      hookSpecificOutput: {
        additionalContext: context,
        hookEventName: "PostToolUse",
      },
    },
  };
}

/** The answer that says nothing. */
const NOTHING: Answer = { isOk: true, value: undefined };

describe("readEditedPath", () => {
  test.each([
    {
      description: "an absolute file_path",
      expected: "/repo/kb/a.md",
      input: hookInput("/repo/kb/a.md"),
    },
    {
      description: "a relative file_path",
      expected: undefined,
      input: hookInput("kb/a.md"),
    },
    {
      description: "no tool_input",
      expected: undefined,
      input: '{"tool_name":"Bash"}',
    },
    {
      description: "a file_path that isn't a string",
      expected: undefined,
      input: '{"tool_input":{"file_path":1}}',
    },
  ])("reads $description", ({ expected, input }) => {
    // When/Then - the path, or none
    expect(readEditedPath(input)).toStrictEqual({
      isOk: true,
      value: expected,
    });
  });

  test("refuses input that isn't JSON", () => {
    // When - reading text that isn't JSON
    const read = readEditedPath("not json");

    // Then - why
    const reads = String.raw`^okf hook reads the JSON Claude Code sends`;
    const stdin = String.raw` a hook on stdin,`;
    const failure = String.raw` and couldn't parse it: `;

    expect(read).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        new RegExp(String.raw`${reads}${stdin}${failure}`, "u")
      ) as unknown,
    });
  });
});

describe("runHook", () => {
  test("shows the agent each error and warning in the file it wrote", () => {
    // Given - a record with unsorted tags, an error under okf.rules, and an
    // unknown status, a warning
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["kb"], "rules": { "tags-sorted": "error" } } }\n'
    );

    repo.write("kb/index.md", ROOT_INDEX);

    repo.write(
      "kb/a.md",
      record(["type: Decision", "title: A", "tags: [b, a]", "status: wip"])
    );

    // When - the hook runs after the write
    const answer = runOn("kb/a.md");

    // Then - the findings, as context for the agent
    const found = String.raw`^okf check found 2 problems`;
    const scope = String.raw` in the file you just wrote:\n`;
    const error = String.raw`- kb\/a\.md:4: error H002 .+\n`;
    const warning = String.raw`- kb\/a\.md:5: warning W105 .+\n`;
    const advice = String.raw`Fix each one before you go on, .+\n`;
    const closing = String.raw`This hook reports and never blocks\.$`;

    expect(answer).toStrictEqual(
      showing(
        expect.stringMatching(
          new RegExp(
            String.raw`${found}${scope}${error}${warning}${advice}${closing}`,
            "u"
          )
        )
      )
    );
  });

  test("says one problem in the singular", () => {
    // Given - a record whose only problem is its missing type
    repo.write("kb/index.md", ROOT_INDEX);

    repo.write(
      "kb/a.md",
      record([
        "title: A",
        "generated: { by: claude-code/1.0, at: 2026-10-01T15:00:00Z }",
      ])
    );

    // When - the hook runs after the write
    const answer = runOn("kb/a.md");

    // Then - one problem
    expect(answer).toStrictEqual(
      showing(
        expect.stringMatching(
          /^okf check found 1 problem in the file you just wrote:\n/u
        )
      )
    );
  });

  test("shows the index rules' findings on the records an edited index lists", () => {
    // Given - the index rules on, and two indexes that each miss a record:
    // the root's, a record beside it, and a subfolder's, a record in it
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["kb"], "rules": { "index-entry-missing": "error" } } }\n'
    );

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", draftRecord("A"));
    repo.write("kb/sub/index.md", "# Sub\n");
    repo.write("kb/sub/b.md", draftRecord("B"));

    // When - the hook runs after the root index's write
    const answer = runOn("kb/index.md");

    // Then - the finding on the root index's record, not the subfolder's
    const found = String.raw`^okf check found 1 problem .+:\n`;
    const error = String.raw`- kb\/a\.md:1: error H007 [^\n]+\n`;
    const advice = String.raw`Fix `;

    expect(answer).toStrictEqual(
      showing(
        expect.stringMatching(
          new RegExp(String.raw`${found}${error}${advice}`, "u")
        )
      )
    );
  });

  test("shows a record that needs a sign-off but isn't a draft", () => {
    // Given - the rule on, and a stable record nobody signed off
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["kb"], "rules": { "unsigned-not-draft": "error" }, "verifiedBy": "human:a" } }\n'
    );

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", draftRecord("A").replace("draft", "stable"));

    // When - the hook runs after the write
    const answer = runOn("kb/a.md");

    // Then - the finding, on its status line
    expect(answer).toStrictEqual(
      showing(expect.stringContaining("\n- kb/a.md:4: error H018 "))
    );
  });

  test("says why when the rule can't tell whose sign-off counts", () => {
    // Given - the rule on, and a signer that isn't an actor
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["kb"], "rules": { "unsigned-not-draft": "error" }, "verifiedBy": "Ann Lee" } }\n'
    );

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", draftRecord("A"));

    // When/Then - refused, naming the rule
    expect(runOn("kb/a.md")).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(
        /^The house rule unsigned-not-draft can't tell whose sign-off counts/u
      ) as unknown,
    });
  });

  test("leaves out a record no index lists after an index edit", () => {
    // Given - the index rules on, a subfolder index that misses its record,
    // and a record at the bundle's root, which has no index
    repo.write(
      "package.json",
      '{ "okf": { "bundles": ["kb"], "rules": { "index-entry-missing": "error" } } }\n'
    );

    repo.write("kb/a.md", draftRecord("A"));
    repo.write("kb/sub/index.md", "# Sub\n");
    repo.write("kb/sub/b.md", draftRecord("B"));

    // When - the hook runs after the subfolder index's write
    const answer = runOn("kb/sub/index.md");

    // Then - the subfolder record's finding alone
    expect(answer).toStrictEqual(
      showing(
        expect.stringMatching(
          /^okf check found 1 problem .+:\n- kb\/sub\/b\.md:1: error H007 /u
        )
      )
    );
  });

  test("checks a file in a linked worktree of the project's repo", () => {
    // Given - a record with no type, committed, and a linked worktree
    const folder = mkdtempSync(path.join(tmpdir(), "okf-hook-worktree-"));
    const worktree = path.join(folder, "wt");

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["title: A"]));
    repo.commitAll("add a");
    repo.git("worktree", "add", "--quiet", worktree);

    try {
      // When - the hook runs on the worktree's record, for the main project
      const answer = runWith(hookInput(path.join(worktree, "kb/a.md")));

      // Then - the finding
      expect(answer).toStrictEqual(
        showing(expect.stringContaining("\n- kb/a.md:"))
      );
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  test.skipIf(!DISK_SPELLING.isCaseInsensitive)(
    "checks a file named in another case as the record git knows",
    () => {
      // Given - a record with no type, committed, then named in upper case
      repo.write("kb/index.md", ROOT_INDEX);
      repo.write("kb/a.md", record(["title: A"]));
      repo.commitAll("add a");

      // When - the hook runs on the path in another case
      const answer = runOn("KB/A.md");

      // Then - the finding, under the path git knows
      expect(answer).toStrictEqual(
        showing(expect.stringContaining("\n- kb/a.md:"))
      );
    }
  );

  test("leaves out the draft notice and the other files' findings", () => {
    // Given - a clean draft, beside a record with no type
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", draftRecord("A"));
    repo.write("kb/b.md", record(["title: B"]));

    // When/Then - nothing to show
    expect(runOn("kb/a.md")).toStrictEqual(NOTHING);
  });

  test("names a file it can't read", () => {
    // Given - a record that isn't valid UTF-8
    repo.write("kb/index.md", ROOT_INDEX);
    writeFileSync(path.join(repo.root, "kb/a.md"), Buffer.from([0xff, 0xfe]));

    // When - the hook runs after the write
    const answer = runOn("kb/a.md");

    // Then - why, as a problem for the agent
    expect(answer).toStrictEqual(
      showing(
        expect.stringContaining(
          "\n- kb/a.md can't be read: it isn't valid UTF-8.\n"
        )
      )
    );
  });

  test.each([
    {
      description: "a file outside the bundles",
      filePath: "README.md",
      setUp: (): void => {
        repo.write("kb/index.md", ROOT_INDEX);
        repo.write("README.md", "# Readme\n");
      },
    },
    {
      description: "a file that isn't Markdown",
      filePath: "kb/a.txt",
      setUp: (): void => {
        repo.write("kb/a.txt", "x\n");
      },
    },
    {
      description: "a file that's gone",
      filePath: "kb/gone.md",
      setUp: (): void => {
        repo.write("kb/index.md", ROOT_INDEX);
      },
    },
    {
      description: "a repo with no okf config",
      filePath: "kb/a.md",
      setUp: (): void => {
        repo.write("package.json", "{}\n");
        repo.write("kb/a.md", record(["title: A"]));
      },
    },
    {
      description: "a repo whose okf config names no bundle",
      filePath: "kb/a.md",
      setUp: (): void => {
        repo.write("package.json", '{ "okf": { "bundles": [] } }\n');
        repo.write("kb/a.md", record(["title: A"]));
      },
    },
    {
      description: "a repo whose okf config it can't read",
      filePath: "kb/a.md",
      setUp: (): void => {
        repo.write("package.json", '{ "okf": { "bundles": "kb" } }\n');
        repo.write("kb/a.md", record(["title: A"]));
      },
    },
    {
      description: "a file outside the bundles, when one isn't a folder",
      filePath: "README.md",
      setUp: (): void => {
        repo.write(
          "package.json",
          '{ "okf": { "bundles": ["kb", "missing"] } }\n'
        );

        repo.write("README.md", "# Readme\n");
      },
    },
    {
      description: "a file okf.exclude leaves out",
      filePath: "kb/a.md",
      setUp: (): void => {
        repo.write(
          "package.json",
          '{ "okf": { "bundles": ["kb"], "exclude": ["kb/a.md"] } }\n'
        );

        repo.write("kb/index.md", ROOT_INDEX);
        repo.write("kb/a.md", record(["title: A"]));
      },
    },
  ])("says nothing for $description", ({ filePath, setUp }) => {
    // Given - a file okf check doesn't read
    setUp();

    // When/Then - nothing
    expect(runOn(filePath)).toStrictEqual(NOTHING);
  });

  test("says nothing for a file outside any repo", () => {
    // Given - a Markdown file in a folder git doesn't track
    const folder = mkdtempSync(path.join(tmpdir(), "okf-hook-"));
    const filePath = path.join(folder, "a.md");

    writeFileSync(filePath, record(["title: A"]));

    try {
      // When/Then - nothing
      expect(runWith(hookInput(filePath))).toStrictEqual(NOTHING);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  test("checks a file in any repo when the project isn't known", () => {
    // Given - a record with no type
    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["title: A"]));

    // When - the hook runs with no project
    const answer = runWith(hookInput(path.join(repo.root, "kb/a.md")), {
      projectDir: undefined,
    });

    // Then - the finding
    expect(answer).toStrictEqual(
      showing(expect.stringContaining("\n- kb/a.md:"))
    );
  });

  test.each([
    { description: "another repo", isRepo: true },
    { description: "a folder outside any repo", isRepo: false },
  ])("says nothing when the project is $description", ({ isRepo }) => {
    // Given - a record with no type, and a project apart from its repo
    const project = mkdtempSync(path.join(tmpdir(), "okf-hook-project-"));

    repo.write("kb/index.md", ROOT_INDEX);
    repo.write("kb/a.md", record(["title: A"]));

    if (isRepo) {
      execFileSync("git", ["init", "--quiet"], { cwd: project });
    }

    try {
      // When/Then - nothing
      expect(
        runWith(hookInput(path.join(repo.root, "kb/a.md")), {
          projectDir: project,
        })
      ).toStrictEqual(NOTHING);
    } finally {
      rmSync(project, { force: true, recursive: true });
    }
  });

  test("says nothing for a tool that named no file", () => {
    // When/Then - nothing for input with no file_path
    expect(runWith('{"tool_name":"Bash"}')).toStrictEqual(NOTHING);
  });

  test.each([
    {
      description: "input that isn't JSON",
      reason: /^okf hook reads the JSON /u,
      setUp: (): string => "not json",
    },
    {
      description: "a bundle that isn't a folder",
      reason: /missing/u,
      setUp: (): string => {
        repo.write(
          "package.json",
          '{ "okf": { "bundles": ["kb", "missing"] } }\n'
        );

        repo.write("kb/a.md", record(["title: A"]));

        return hookInput(path.join(repo.root, "kb/a.md"));
      },
    },
    {
      description: "a repo whose index git can't read",
      reason: /index/u,
      setUp: (): string => {
        repo.write("kb/index.md", ROOT_INDEX);
        repo.write("kb/a.md", draftRecord("A"));
        writeFileSync(path.join(repo.root, ".git/index"), "not an index");

        return hookInput(path.join(repo.root, "kb/a.md"));
      },
    },
  ])("fails, without blocking, on $description", ({ reason, setUp }) => {
    // Given - input the hook can't act on
    const input = setUp();

    // When/Then - why
    expect(runWith(input)).toStrictEqual({
      isOk: false,
      reason: expect.stringMatching(reason) as unknown,
    });
  });
});
