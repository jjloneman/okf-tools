import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { readRenamed } from "#test/renamed-sources";
import { useTestRepo } from "#test/repo";
import { CITING, CITING_NEW } from "#test/source-history";

import type { UnseenCommits } from "./check-file.ts";

import { readTextsAt } from "./git-blobs.ts";
import { markMovedModules, type MoveCandidate } from "./moved-sources.ts";

/** The current test's scratch repo, fresh for each test. */
const { repo } = useTestRepo();

/** The module the record cites, importing a helper beside it. */
const MODULE = 'import { x } from "./x.ts";\n\nexport const a = x;\n';

/** The same module one folder deeper, its import rewritten to match. */
const MOVED = 'import { x } from "../x.ts";\n\nexport const a = x;\n';

/** What each test reads when nothing is followed. */
const NOTHING = {
  failures: [],
  moved: new Map([["kb/a.md", []]]),
  renamed: new Map([["kb/a.md", []]]),
};

/** What each test reads when `src/a.ts` is followed to `src/lib/a.ts`. */
const FOLLOWED = {
  failures: [],
  moved: new Map([["kb/a.md", ["src/a.ts"]]]),
  renamed: new Map([["kb/a.md", ["src/a.ts -> src/lib/a.ts"]]]),
};

/**
 * Commit the record citing `src/a.ts` beside the module and its helper,
 * then move the module a folder deeper with `git mv`, write it as given,
 * and commit that.
 *
 * @param text - The module's text at its new path.
 */
function commitMove(text: string): void {
  repo.write("src/x.ts", "export const x = 1;\n");
  repo.write("src/a.ts", MODULE);
  repo.write("kb/a.md", CITING);
  repo.commitAll("add the record");
  mkdirSync(path.join(repo.root, "src/lib"));
  repo.git("mv", "src/a.ts", "src/lib/a.ts");
  repo.write("src/lib/a.ts", text);
  repo.commitAll("move a");
}

/** Read the scratch repo's `kb/a.md`, as `okf check` does. */
function readRecord(): ReturnType<typeof readRenamed> {
  return readRenamed({ records: ["kb/a.md"], repo });
}

describe("markMovedModules", () => {
  test("marks a module moved with its imports rewritten, before and after the fix", () => {
    // Given - a record, then its cited module moved a folder deeper, its
    // import rewritten to name the same file
    commitMove(MOVED);

    // When - reading its history, then again once it cites the new path,
    // uncommitted and then committed, with no re-stamp
    const gone = readRecord();
    repo.write("kb/a.md", CITING_NEW);
    const cited = readRecord();
    repo.commitAll("cite the new path");
    const committed = readRecord();

    // Then - each time, the old path's new name, as a move
    expect(gone).toStrictEqual(FOLLOWED);
    expect(cited).toStrictEqual(FOLLOWED);
    expect(committed).toStrictEqual(FOLLOWED);
  });

  test("marks a module moved with its imports rewritten and reformatted", () => {
    // Given - a record, then its cited module moved a folder deeper, its
    // import rewritten and its blank line and spacing changed
    commitMove(
      MOVED.replace("\n\nexport", "\n\n\nexport  ").replace("= x", "=  x")
    );

    // When - reading its history
    const read = readRecord();

    // Then - the old path's new name, as a move
    expect(read).toStrictEqual(FOLLOWED);
  });

  test("marks each of several small modules moved together", () => {
    // Given - a record citing three modules that share their import lines,
    // all moved a folder deeper together
    const names = ["a", "b", "c"];
    repo.write("src/x.ts", "export const x = 1;\n");

    for (const name of names) {
      repo.write(
        `src/${name}.ts`,
        `import { x } from "./x.ts";\n\nexport const ${name} = x;\n`
      );
    }

    repo.write(
      "kb/a.md",
      CITING.replace(
        "[{ resource: ../src/a.ts }]",
        "[{ resource: ../src/a.ts }, { resource: ../src/b.ts }, { resource: ../src/c.ts }]"
      )
    );

    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));

    for (const name of names) {
      repo.git("mv", `src/${name}.ts`, `src/lib/${name}.ts`);

      repo.write(
        `src/lib/${name}.ts`,
        `import { x } from "../x.ts";\n\nexport const ${name} = x;\n`
      );
    }

    repo.commitAll("move them");

    // When - reading its history
    const { moved, renamed } = readRecord();

    // Then - each to its own new path
    expect(renamed.get("kb/a.md")).toStrictEqual(
      names.map((name) => `src/${name}.ts -> src/lib/${name}.ts`)
    );

    expect(moved.get("kb/a.md")).toStrictEqual(
      names.map((name) => `src/${name}.ts`)
    );
  });

  test("marks a moved module renamed again with git mv, uncommitted", () => {
    // Given - a record, its cited module moved with its import rewritten,
    // then moved again whole with git mv, uncommitted
    commitMove(MOVED);
    mkdirSync(path.join(repo.root, "src/lib2"));
    repo.git("mv", "src/lib/a.ts", "src/lib2/a.ts");

    // When - reading its history
    const { renamed } = readRecord();

    // Then - from the path it cited to the newest
    expect(renamed.get("kb/a.md")).toStrictEqual(["src/a.ts -> src/lib2/a.ts"]);
  });

  test.each([
    {
      change: () => {
        commitMove(MOVED.replace("= x;", "= x + 1;"));
      },
      description: "moved with its code changed",
    },
    {
      change: () => {
        commitMove(MOVED.replace("../x.ts", "../y.ts"));
      },
      description: "moved with an import changed to name another file",
    },
    {
      change: () => {
        commitMove(MOVED);
        repo.write("src/lib/a.ts", MOVED.replace("= x;", "= x + 1;"));
        repo.commitAll("change a");
      },
      description: "changed in a commit after its move",
    },
    {
      change: () => {
        commitMove(MOVED);
        repo.write("src/lib/a.ts", MOVED.replace("= x;", "= x + 1;"));
      },
      description: "changed after its move, uncommitted",
    },
    {
      change: () => {
        repo.write("src/x.ts", "export const x = 1;\n");
        repo.write("src/a.ts", MODULE);
        repo.write("kb/a.md", CITING);
        repo.commitAll("add the record");
        mkdirSync(path.join(repo.root, "src/lib"));
        repo.git("mv", "src/a.ts", "src/lib/a.ts");
        repo.write("src/lib/a.ts", MOVED);
        repo.git("add", "src/lib/a.ts");
      },
      description: "moved and changed, uncommitted",
    },
  ])("doesn't mark a module $description", ({ change }) => {
    // Given - a record, then its cited module moved with more than its
    // imports changed, or not yet committed
    change();

    // When - reading its history
    const read = readRecord();

    // Then - the change counts
    expect(read).toStrictEqual(NOTHING);
  });

  test("doesn't mark a file that isn't a module, renamed with a change", () => {
    // Given - a record citing a Markdown file, then the file moved with one
    // line changed
    repo.write("docs/a.md", "# A\n\nSee [x](./x.md).\n");
    repo.write("kb/a.md", CITING.replace("../src/a.ts", "../docs/a.md"));
    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "docs/lib"));
    repo.git("mv", "docs/a.md", "docs/lib/a.md");
    repo.write("docs/lib/a.md", "# A\n\nSee [x](../x.md).\n");
    repo.commitAll("move a");

    // When - reading its history
    const read = readRecord();

    // Then - only an exact rename is followed for it
    expect(read).toStrictEqual(NOTHING);
  });

  test("keeps an exact rename beside a moved module", () => {
    // Given - a record citing two modules: one renamed whole, one moved
    // with its import rewritten
    repo.write("src/x.ts", "export const x = 1;\n");
    repo.write("src/a.ts", MODULE);
    repo.write("src/b.ts", "export const b = 2;\n");

    repo.write(
      "kb/a.md",
      CITING.replace(
        "[{ resource: ../src/a.ts }]",
        "[{ resource: ../src/a.ts }, { resource: ../src/b.ts }]"
      )
    );

    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.git("mv", "src/b.ts", "src/lib/b.ts");
    repo.write("src/lib/a.ts", MOVED);
    repo.commitAll("move them");

    // When - reading its history
    const { moved, renamed } = readRecord();

    // Then - both followed, only the module marked as moved
    expect(renamed.get("kb/a.md")).toStrictEqual([
      "src/a.ts -> src/lib/a.ts",
      "src/b.ts -> src/lib/b.ts",
    ]);

    expect(moved.get("kb/a.md")).toStrictEqual(["src/a.ts"]);
  });

  test("keeps the working tree's exact renames out of the moved modules", () => {
    // Given - a record citing two modules, one moved with its import
    // rewritten, then the other and an uncited one renamed whole, uncommitted
    repo.write("src/x.ts", "export const x = 1;\n");
    repo.write("src/a.ts", MODULE);
    repo.write("src/b.ts", "export const b = 2;\n");
    repo.write("src/z.ts", "export const z = 3;\n");

    repo.write(
      "kb/a.md",
      CITING.replace(
        "[{ resource: ../src/a.ts }]",
        "[{ resource: ../src/a.ts }, { resource: ../src/b.ts }]"
      )
    );

    repo.commitAll("add the record");
    mkdirSync(path.join(repo.root, "src/lib"));
    repo.git("mv", "src/a.ts", "src/lib/a.ts");
    repo.write("src/lib/a.ts", MOVED);
    repo.commitAll("move a");
    repo.git("mv", "src/b.ts", "src/lib/b.ts");
    repo.git("mv", "src/z.ts", "src/lib/z.ts");

    // When - reading its history
    const { moved, renamed } = readRecord();

    // Then - the uncited rename isn't followed, and only the module that
    // moved with its imports changed is marked as moved
    expect(renamed.get("kb/a.md")).toStrictEqual([
      "src/a.ts -> src/lib/a.ts",
      "src/b.ts -> src/lib/b.ts",
    ]);

    expect(moved.get("kb/a.md")).toStrictEqual(["src/a.ts"]);
  });

  test("doesn't pair a module cited since, while every path cited then is there", () => {
    // Given - a record citing a module, then a module added and cited too,
    // with no re-stamp
    repo.write("src/x.ts", "export const x = 1;\n");
    repo.write("src/a.ts", MODULE);
    repo.write("kb/a.md", CITING);
    repo.commitAll("add the record");
    repo.write("src/n.ts", MODULE);
    repo.commitAll("add n");

    repo.write(
      "kb/a.md",
      CITING.replace(
        "[{ resource: ../src/a.ts }]",
        "[{ resource: ../src/a.ts }, { resource: ../src/n.ts }]"
      )
    );

    // When - reading its history
    const read = readRecord();

    // Then - nothing followed
    expect(read).toStrictEqual(NOTHING);
  });

  test("says why git couldn't pair a record's modules", () => {
    // Given - a candidate whose re-stamp git doesn't have
    const unseen = new Map<string, UnseenCommits>();

    // When - marking its moved modules
    const failures = markMovedModules({
      candidates: [fabricateCandidate({ lastSeen: "0".repeat(40) })],
      readTexts: (names) => readTextsAt({ names, repoRoot: repo.root }),
      repoRoot: repo.root,
      unseen,
    });

    // Then - git's reason, and nothing marked
    const question = String.raw`^Couldn't tell which sources of kb\/a\.md`;
    const change =
      String.raw` moved with only their layout and imports` +
      String.raw` changed:`;
    const cause = String.raw` Couldn't list the files moved since 0{40}:`;
    const fallback = String.raw` .+; T006 to T008 judge them as before\.$`;

    expect(failures).toStrictEqual([
      expect.stringMatching(
        new RegExp(String.raw`${question}${change}${cause}${fallback}`, "su")
      ),
    ]);

    expect(unseen).toStrictEqual(new Map());
  });

  test("says why git couldn't read a record's modules", () => {
    // Given - a candidate whose module moved, and a reader that fails
    commitMove(MOVED);
    const unseen = new Map<string, UnseenCommits>();

    // When - marking its moved modules
    const failures = markMovedModules({
      candidates: [
        fabricateCandidate({
          head: repo.git("rev-parse", "HEAD").trim(),
          lastSeen: repo.git("rev-parse", "HEAD~1").trim(),
        }),
      ],
      readTexts: () => ({ isOk: false, reason: "fatal: broken" }),
      repoRoot: repo.root,
      unseen,
    });

    // Then - the reason, and nothing marked
    expect(failures).toStrictEqual([
      "Couldn't tell which sources of kb/a.md moved with only their layout and imports changed: fatal: broken; T006 to T008 judge them as before.",
    ]);

    expect(unseen).toStrictEqual(new Map());
  });

  test("skips a pair whose path has a line break", () => {
    // Given - a record citing a module moved with its import rewritten, to
    // a name with a line break
    commitMove(MOVED);
    repo.write("src/c.ts", MODULE);
    repo.commitAll("add c");
    const lastSeen = repo.git("rev-parse", "HEAD").trim();
    repo.git("mv", "src/c.ts", "src/lib/c\nd.ts");
    repo.write("src/lib/c\nd.ts", MOVED);
    repo.commitAll("move it");
    const unseen = new Map<string, UnseenCommits>();

    // When - marking its moved modules
    const failures = markMovedModules({
      candidates: [
        fabricateCandidate({
          head: repo.git("rev-parse", "HEAD").trim(),
          heldKeys: new Set(["src/c.ts"]),
          lastSeen,
          touched: new Set(["src/c.ts", "src/lib/c\nd.ts"]),
        }),
      ],
      readTexts: () => ({ isOk: false, reason: "fatal: read" }),
      repoRoot: repo.root,
      unseen,
    });

    // Then - nothing read, and nothing said
    expect(failures).toStrictEqual([]);
    expect(unseen).toStrictEqual(new Map());
  });
});

/** A candidate for `kb/a.md`, citing `src/a.ts`, with no other changes. */
function fabricateCandidate(params: {
  /** `HEAD`'s commit. @example "9a8b7c6d…" */
  head?: string;

  /** The paths it cited. @example `new Set(["src/a.ts"])` */
  heldKeys?: ReadonlySet<string>;

  /** Its newest re-stamp. @example "5e6f7a8b…" */
  lastSeen: string;

  /**
   * The paths the diff to `HEAD` touched.
   *
   * @example `new Set(["src/a.ts", "src/lib/a.ts"])`
   */
  touched?: ReadonlySet<string>;
}): MoveCandidate {
  const {
    head = "1".repeat(40),
    heldKeys = new Set(["src/a.ts"]),
    lastSeen,
    touched = new Set(["src/a.ts", "src/lib/a.ts"]),
  } = params;

  return {
    commits: {
      comparedStamp: { hash: lastSeen, path: "kb/a.md", shortHash: "" },
      hasUncommittedStamp: false,
      importOnlyPaths: new Set(),
      importOnlyRenames: new Set(),
      lastSeen: { hash: lastSeen, path: "kb/a.md", shortHash: "" },
      renamedPaths: new Map(),
      restamps: [lastSeen],
      splitOrigins: new Map(),
      splitPaths: new Set(),
      splitTargets: new Map(),
      unseen: new Set(),
    },
    head,
    heldKeys,
    lastSeen,
    recordPath: "kb/a.md",
    sinceHead: { renames: [], touched: new Set() },
    toHead: { renames: [], touched: new Set(touched) },
  };
}
