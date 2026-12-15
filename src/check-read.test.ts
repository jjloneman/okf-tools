import { describe, expect, test } from "vitest";

import { record, useTestRepo } from "#test/repo";

import { readBundles } from "./check-read.ts";
import { createOutput } from "./output.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** Read the scratch repo's `kb` bundle, for one file or every file. */
function read(params: {
  /** The one file to read the history of, or none. @example "kb/a.md" */
  onlyPath: string | undefined;

  /** Whether to read the branch's commits. @example true */
  shouldReadBranch: boolean;
}): ReturnType<typeof readBundles> {
  return readBundles({
    context: {
      bundleDirs: ["kb"],
      cwd: repo.root,
      excludeGlobs: [],
      output: createOutput("okf"),
      repoRoot: repo.root,
    },
    shouldCountUncommitted: true,
    ...params,
  });
}

describe("readBundles", () => {
  test("reads only one file's base text and citing records under onlyPath", () => {
    // Given - two records citing one source, committed on main, then all
    // three changed on a branch
    repo.write("src/a.ts", "a\n");

    repo.write(
      "kb/a.md",
      record(["title: A", "sources: [{ resource: ../src/a.ts }]"])
    );

    repo.write(
      "kb/b.md",
      record(["title: B", "sources: [{ resource: ../src/a.ts }]"])
    );

    repo.commitAll("add the records");
    repo.git("switch", "--quiet", "-c", "side");
    repo.git("branch", "--quiet", "--set-upstream-to", "main");
    repo.write("src/a.ts", "a2\n");

    repo.write(
      "kb/a.md",
      record(["title: A2", "sources: [{ resource: ../src/a.ts }]"])
    );

    repo.write(
      "kb/b.md",
      record(["title: B2", "sources: [{ resource: ../src/a.ts }]"])
    );

    repo.commitAll("edit all");

    // When - reading for one file, and for all
    const one = read({ onlyPath: "kb/a.md", shouldReadBranch: true });
    const all = read({ onlyPath: undefined, shouldReadBranch: true });

    // Then - the base text and the citing records of that file alone
    const baseTexts = (outcome: typeof one): Record<string, boolean> =>
      Object.fromEntries(
        (outcome.isOk ? outcome.value.bundles : []).flatMap(({ files }) =>
          files.map((file) => [file.filePath, file.baseText !== undefined])
        )
      );

    expect(baseTexts(one)).toStrictEqual({ "kb/a.md": true, "kb/b.md": false });
    expect(baseTexts(all)).toStrictEqual({ "kb/a.md": true, "kb/b.md": true });
    expect(one.isOk && [...one.value.citingKeys]).toStrictEqual(["kb/a.md"]);

    expect(all.isOk && [...all.value.citingKeys].sort()).toStrictEqual([
      "kb/a.md",
      "kb/b.md",
    ]);
  });

  test("counts only uncommitted changes as the branch's without reading it", () => {
    // Given - a record citing a source changed in a branch commit
    repo.write("src/a.ts", "a\n");

    repo.write(
      "kb/a.md",
      record(["title: A", "sources: [{ resource: ../src/a.ts }]"])
    );

    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "side");
    repo.git("branch", "--quiet", "--set-upstream-to", "main");
    repo.write("src/a.ts", "a2\n");
    repo.commitAll("edit a");

    // When - reading without the branch's commits
    const withoutBranch = read({
      onlyPath: "kb/a.md",
      shouldReadBranch: false,
    });

    // Then - no record cites a change on the branch
    expect(
      withoutBranch.isOk && [...withoutBranch.value.citingKeys]
    ).toStrictEqual([]);
  });
});
