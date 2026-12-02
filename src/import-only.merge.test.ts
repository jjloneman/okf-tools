import { afterEach, describe, expect, test, vi } from "vitest";

import {
  addCited,
  CITING,
  commitAt,
  MODULE,
  readImportOnly,
} from "#test/import-only";
import { useTestRepo } from "#test/repo";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("markImportOnlyPaths in a history with a merge", () => {
  test("marks a module whose import moved after a merge, by the commit", () => {
    // Given - a record re-stamped on a branch that changed its cited module
    // and the record's text, then re-stamped later on main, merged keeping
    // main's stamp, then the module's import moved
    commitAt({
      date: 1,
      message: "add the record",
      repo,
      write: () => {
        addCited(repo);
      },
    });
    repo.git("switch", "--quiet", "-c", "change");
    commitAt({
      date: 2,
      message: "change the code, and re-stamp",
      repo,
      write: () => {
        repo.write("src/a.ts", MODULE.replace("helper();", "helper() + 1;"));
        repo.write(
          "kb/a.md",
          `${CITING.replace("15:00:00Z", "16:00:00Z")}\nMore.\n`
        );
      },
    });
    repo.git("switch", "--quiet", "main");
    commitAt({
      date: 3,
      message: "re-stamp the record",
      repo,
      write: () => {
        repo.write("kb/a.md", CITING.replace("15:00:00Z", "17:00:00Z"));
      },
    });
    commitAt({
      date: 4,
      message: "merge",
      repo,
      write: () => {
        repo.git("merge", "--quiet", "--no-commit", "-X", "ours", "change");
      },
    });
    commitAt({
      date: 5,
      message: "move the import",
      repo,
      write: () => {
        repo.write(
          "src/a.ts",
          MODULE.replace("helper();", "helper() + 1;").replace(
            "./helper.ts",
            "./lib/helper.ts"
          )
        );
      },
    });

    // When - reading its history
    const { failures, importOnly } = readImportOnly({
      records: ["kb/a.md"],
      repo,
    });

    // Then - the one unseen commit changed only an import, though the
    // newest re-stamp saw other code
    expect(failures).toStrictEqual([]);
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", ["src/a.ts"]]]));
  });

  test("doesn't mark a module put back, after a merge, to what the newest re-stamp saw", () => {
    // Given - a record re-stamped on a branch that changed its cited
    // module and the record's text, then re-stamped later on main, merged
    // keeping main's stamp, then the module put back to main's text with an
    // import moved
    commitAt({
      date: 1,
      message: "add the record",
      repo,
      write: () => {
        addCited(repo);
      },
    });
    repo.git("switch", "--quiet", "-c", "change");
    commitAt({
      date: 2,
      message: "change the code, and re-stamp",
      repo,
      write: () => {
        repo.write("src/a.ts", MODULE.replace("helper();", "helper() + 1;"));
        repo.write(
          "kb/a.md",
          `${CITING.replace("15:00:00Z", "16:00:00Z")}\nMore.\n`
        );
      },
    });
    repo.git("switch", "--quiet", "main");
    commitAt({
      date: 3,
      message: "re-stamp the record",
      repo,
      write: () => {
        repo.write("kb/a.md", CITING.replace("15:00:00Z", "17:00:00Z"));
      },
    });
    commitAt({
      date: 4,
      message: "merge",
      repo,
      write: () => {
        repo.git("merge", "--quiet", "--no-commit", "-X", "ours", "change");
      },
    });
    commitAt({
      date: 5,
      message: "put the code back, and move the import",
      repo,
      write: () => {
        repo.write(
          "src/a.ts",
          MODULE.replace("./helper.ts", "./lib/helper.ts")
        );
      },
    });

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the record's text was written against the branch's code, so
    // the change counts
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module first added by an unseen commit", () => {
    // Given - a record re-stamped on a branch, merged with one that added
    // its cited module
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "-c", "add");
    repo.write("src/a.ts", MODULE);
    repo.commitAll("add a");
    repo.git("switch", "--quiet", "main");
    repo.write("kb/a.md", CITING.replace("15:00:00Z", "16:00:00Z"));
    repo.commitAll("re-stamp the record");
    repo.git("merge", "--quiet", "--no-edit", "--no-ff", "add");

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - nothing to compare the new module with
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });

  test("doesn't mark a module a merged history's root commit added", () => {
    // Given - a record citing a module that a history with no common
    // commit added, merged in after the record
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.git("switch", "--quiet", "--orphan", "other");
    repo.write("src/a.ts", MODULE);
    repo.commitAll("add a");
    repo.git("switch", "--quiet", "main");
    repo.git(
      "merge",
      "--quiet",
      "--no-edit",
      "--allow-unrelated-histories",
      "other"
    );

    // When - reading its history
    const { importOnly } = readImportOnly({ records: ["kb/a.md"], repo });

    // Then - the root commit has no parent to compare with
    expect(importOnly).toStrictEqual(new Map([["kb/a.md", []]]));
  });
});
